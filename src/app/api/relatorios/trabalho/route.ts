import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { protegerApi } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { todayISO } from "@/lib/format";
import { registrarAcesso } from "@/lib/actions/utils";
import { aba, gerarPlanilha, paraData, respostaPlanilha } from "@/lib/planilha";
import { carregarRelatorioTrabalho, senhasDosClientes, type LinhaTrabalho, type RelatorioFuncionario } from "@/lib/relatorio-trabalho";
import { gerarPdfRelatorio } from "@/lib/relatorio-trabalho/pdf";
import { INDICADORES, contagemVazia, cpfBR, dataBR, nomeArquivoRelatorio, periodoRelatorio, comDeclarados, type ComplementoDia } from "@/lib/relatorio-trabalho/formato";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Relatório de trabalho do funcionário (diário ou mensal) em Excel ou PDF, no formato da planilha da equipe.
 * ?tipo=dia&data=AAAA-MM-DD | ?tipo=mes&mes=AAAA-MM · &usuario=<id>|todos · &formato=xlsx|pdf
 * Cada um gera o próprio; o de outra pessoa ou de todos exige metas.ver_equipe (conferido também no banco).
 * A senha INSS sai sempre para quem pode vê-la na ficha do cliente (clientes.write) e o acesso fica registrado.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  const bloqueio = await protegerApi(session);
  if (bloqueio) return bloqueio;
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!can(session.profile, "clientes.view")) return NextResponse.json({ error: "Sem permissão" }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  const p = periodoRelatorio(sp.get("tipo"), sp.get("tipo") === "mes" ? sp.get("mes") : sp.get("data"), todayISO());
  const equipe = can(session.profile, "metas.ver_equipe");
  const pedido = sp.get("usuario");
  const usuario = equipe ? (pedido === "todos" ? null : pedido && UUID_RE.test(pedido) ? pedido : session.userId) : session.userId;
  const formato = sp.get("formato") === "pdf" ? "pdf" : "xlsx";
  // controle interno: a senha sai sempre para quem pode vê-la na ficha do cliente (o acesso fica registrado)
  const comSenha = can(session.profile, "clientes.write");

  const supabase = await createClient();
  const { data: permitido } = await supabase.rpc("rate_limit", { p_acao: "exportar", p_max: 30, p_janela_seg: 3600 });
  if (permitido !== true) return NextResponse.json({ error: "Muitas exportações em pouco tempo." }, { status: 429 });

  const { grupos, erro } = await carregarRelatorioTrabalho(usuario, p.de, p.ate);
  if (erro) return NextResponse.json({ error: erro }, { status: 400 });
  const linhas = grupos.flatMap((g) => g.linhas);
  if (comSenha && linhas.length) {
    const senhas = await senhasDosClientes(linhas.map((l) => l.cliente_id));
    for (const l of linhas) l.senha = senhas.get(l.cliente_id) ?? null;
    await registrarAcesso("VISUALIZACAO_SIGILOSA", "clientes", null, { campo: "senha_gov", origem: "relatorio_trabalho", clientes: senhas.size, de: p.de, ate: p.ate });
  }
  await registrarAcesso("EXPORTACAO", "relatorio_trabalho", usuario, { de: p.de, ate: p.ate, formato, linhas: linhas.length, com_senha: comSenha });

  const nomeFuncionario = usuario === null ? "Todos os funcionários" : (grupos[0]?.nome ?? (usuario === session.userId ? session.profile.full_name : "Funcionário"));
  const periodo = p.de === p.ate ? dataBR(p.de) : `${dataBR(p.de)} a ${dataBR(p.ate)}`;
  const empresa = session.empresa?.nome ?? "";
  const geradoPor = session.profile.full_name || session.profile.email;
  const arquivo = nomeArquivoRelatorio(p.tipo, p.valor, usuario === null ? "todos" : nomeFuncionario);
  // relatório de uma pessoa sem nenhuma atividade: mesmo assim sai com o nome dela
  const lista: RelatorioFuncionario[] = grupos.length ? grupos : [{ usuario_id: usuario ?? "", nome: nomeFuncionario, linhas: [], contagem: contagemVazia(), extras: [] }];

  if (formato === "pdf") {
    const pdf = await gerarPdfRelatorio({ titulo: p.titulo, periodo, empresa, geradoPor, grupos: lista, comSenha });
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${arquivo}.pdf"`, "Cache-Control": "no-store" },
    });
  }

  const colunas = [
    { titulo: "ITEM", valor: (l: LinhaTrabalho & { item: number }) => l.item, formato: "inteiro" as const, largura: 6 },
    { titulo: "NOME DO CLIENTE", valor: (l: LinhaTrabalho) => l.cliente_nome, largura: 34 },
    { titulo: "CPF", valor: (l: LinhaTrabalho) => cpfBR(l.cpf), largura: 16 },
    { titulo: "SENHA INSS", valor: (l: LinhaTrabalho) => (comSenha ? (l.senha ?? "") : ""), largura: 15 },
    { titulo: "SEMANA", valor: (l: LinhaTrabalho) => l.semana, formato: "inteiro" as const, largura: 9 },
    { titulo: "CAUSA", valor: (l: LinhaTrabalho) => l.causa, largura: 20 },
    { titulo: "PENDÊNCIAS", valor: (l: LinhaTrabalho) => l.pendencias, largura: 70 },
    { titulo: "CORRETOR", valor: (l: LinhaTrabalho) => l.corretor, largura: 16 },
    { titulo: "RESOLUÇÃO", valor: (l: LinhaTrabalho) => paraData(l.resolucao), formato: "data" as const, largura: 12 },
    { titulo: "AUTODECLARAÇÃO", valor: (l: LinhaTrabalho) => paraData(l.autodeclaracao), formato: "data" as const, largura: 15 },
  ];
  const buf = await gerarPlanilha({
    titulo: `${p.titulo} — ${nomeFuncionario}`,
    empresa,
    usuario: geradoPor,
    filtros: [`Período: ${periodo}`, `Funcionário(a): ${nomeFuncionario}`],
    resumo: lista.length > 1 ? lista.map((g) => ({ rotulo: `${g.nome} — clientes trabalhados`, valor: g.linhas.length })) : undefined,
    abas: [
      ...lista.map((g) => aba(g.nome, colunas, g.linhas.map((l, i) => ({ ...l, item: i + 1 })))),
      // resumo automático: o que o sistema captou de cada um, por tipo de trabalho
      aba("Resumo automático", [
        { titulo: "FUNCIONÁRIO(A)", valor: (g: RelatorioFuncionario) => g.nome, largura: 28 },
        { titulo: "CLIENTES", valor: (g: RelatorioFuncionario) => g.linhas.length, formato: "inteiro" as const, largura: 10 },
        ...INDICADORES.map((i) => ({
          titulo: i.rotulo.toUpperCase(),
          valor: (g: RelatorioFuncionario) => comDeclarados(g.contagem, g.extras)[i.k],
          formato: "inteiro" as const,
          largura: 14,
        })),
      ], lista),
      // o que cada um completou no resumo do dia (ligações e trabalho fora do sistema)
      aba("Fora do sistema", [
        { titulo: "FUNCIONÁRIO(A)", valor: (e: ComplementoDia & { nome: string }) => e.nome, largura: 26 },
        { titulo: "DATA", valor: (e: ComplementoDia & { nome: string }) => paraData(e.data), formato: "data" as const, largura: 12 },
        { titulo: "LIGAÇÕES", valor: (e: ComplementoDia & { nome: string }) => e.ligacoes, formato: "inteiro" as const, largura: 10 },
        { titulo: "VISITAS", valor: (e: ComplementoDia & { nome: string }) => e.visitas, formato: "inteiro" as const, largura: 10 },
        { titulo: "LIGAÇÕES SEM CADASTRO", valor: (e: ComplementoDia & { nome: string }) => e.ligacoes_sem_cadastro.join("\n"), largura: 40 },
        { titulo: "OUTRAS ATIVIDADES (FORA DO SISTEMA)", valor: (e: ComplementoDia & { nome: string }) => e.atividades ?? "", largura: 60 },
        { titulo: "DIFICULDADES", valor: (e: ComplementoDia & { nome: string }) => e.dificuldades ?? "", largura: 40 },
      ], lista.flatMap((g) => g.extras.map((e) => ({ ...e, nome: g.nome })))),
    ],
  });
  const resp = respostaPlanilha(buf, arquivo);
  resp.headers.set("Content-Disposition", `attachment; filename="${arquivo}.xlsx"`);
  return resp;
}
