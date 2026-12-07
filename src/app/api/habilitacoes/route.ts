import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { protegerApi } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { todayISO } from "@/lib/format";
import { registrarAcesso } from "@/lib/actions/utils";
import { aba, gerarPlanilha, paraData, respostaPlanilha } from "@/lib/planilha";
import { carregarHabilitacoes, nomeMes, type Habilitacao } from "@/lib/habilitacoes";

export const dynamic = "force-dynamic";

/** Planilha das habilitações do ano, separadas por mês (feitas e para habilitar). */
export async function GET(req: NextRequest) {
  const session = await getSession();
  const bloqueio = await protegerApi(session);
  if (bloqueio) return bloqueio;
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!can(session.profile, "clientes.view")) return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  const p = req.nextUrl.searchParams.get("ano");
  const ano = p && /^\d{4}$/.test(p) ? p : todayISO().slice(0, 4);
  const supabase = await createClient();
  const { data: permitido } = await supabase.rpc("rate_limit", { p_acao: "exportar", p_max: 30, p_janela_seg: 3600 });
  if (permitido !== true) return NextResponse.json({ error: "Muitas exportações em pouco tempo." }, { status: 429 });

  const { meses } = await carregarHabilitacoes();
  const doAno = meses.filter((m) => m.mes.startsWith(ano)).sort((a, b) => a.mes.localeCompare(b.mes));
  const linhas = doAno.flatMap((m) => [...m.aFazer, ...m.feitas].map((h) => ({ ...h, mes: m.mes })));
  await registrarAcesso("EXPORTACAO", "cliente_casos", null, { relatorio: "habilitacoes", ano, linhas: linhas.length });

  const colunas = [
    { titulo: "Mês", valor: (h: Habilitacao & { mes: string }) => nomeMes(h.mes), largura: 16 },
    { titulo: "Situação", valor: (h: Habilitacao) => (h.feita ? "Habilitada" : "Para habilitar"), largura: 14 },
    { titulo: "Data", valor: (h: Habilitacao) => paraData(h.data), formato: "data" as const, largura: 12 },
    { titulo: "Habilitado por", valor: (h: Habilitacao) => (h.feita ? (h.habilitado_por ?? "não registrado") : ""), largura: 18 },
    { titulo: "Cliente", valor: (h: Habilitacao) => h.cliente, largura: 34 },
    { titulo: "CPF", valor: (h: Habilitacao) => h.documento ?? "", largura: 15 },
    { titulo: "Tipo", valor: (h: Habilitacao) => h.tipo, largura: 20 },
    { titulo: "Assessor", valor: (h: Habilitacao) => h.corretor ?? "", largura: 16 },
    { titulo: "Protocolo INSS", valor: (h: Habilitacao) => h.protocolo_inss ?? "", largura: 18 },
    { titulo: "Estado atual", valor: (h: Habilitacao) => h.situacao_atual ?? "", largura: 40 },
  ];
  const buf = await gerarPlanilha({
    titulo: `Habilitações por mês — ${ano}`,
    empresa: session.empresa?.nome ?? "",
    usuario: session.profile.full_name || session.profile.email,
    filtros: [`Ano: ${ano}`],
    resumo: doAno.map((m) => ({ rotulo: `${nomeMes(m.mes)} — habilitadas${m.aFazer.length ? ` (+${m.aFazer.length} para habilitar)` : ""}`, valor: m.feitas.length })),
    abas: [aba("Habilitações", colunas, linhas)],
  });
  return respostaPlanilha(buf, `habilitacoes-${ano}`);
}
