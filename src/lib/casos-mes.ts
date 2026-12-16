import type { createClient } from "@/lib/supabase/server";
import { aplicarFiltros, argsResumo, type FiltrosCasos, type LinhaResumo, type ResumoCasos } from "./casos";

type Banco = Awaited<ReturnType<typeof createClient>>;

// O intervalo é fechado no início e aberto no fim, inclusive na virada de ano.
export function intervaloMes(ano: number, mes: number) {
  const dia = (m: number) => new Date(Date.UTC(ano, m - 1, 1)).toISOString().slice(0, 10);
  return `and(recebido_em.gte.${dia(mes)},recebido_em.lt.${dia(mes + 1)})`;
}

export async function periodoRecebimento(db: Banco, f: FiltrosCasos) {
  if (!f.mes) return null;
  if (f.ano) return intervaloMes(f.ano, f.mes);
  // O ano da planilha pode estar vazio ou diferir do ano de recebimento.
  const extremo = (ascending: boolean) => db.from("cliente_casos").select("recebido_em")
    .not("recebido_em", "is", null).order("recebido_em", { ascending }).limit(1).maybeSingle();
  const [inicio, fim] = await Promise.all([extremo(true), extremo(false)]);
  if (inicio.error || fim.error) throw new Error("Não foi possível consultar as datas de recebimento.");
  if (!inicio.data || !fim.data) return "recebido_em.not.is.null";
  const primeiro = Number(inicio.data.recebido_em.slice(0, 4));
  const ultimo = Number(fim.data.recebido_em.slice(0, 4));
  const meses = [];
  for (let ano = primeiro; ano <= ultimo; ano++) meses.push(intervaloMes(ano, f.mes));
  return meses.join(",");
}

interface Registro {
  cliente_id: string; recebido_em: string; status: string; tipo: string;
  cidade: string | null; cidade_chave: string | null; corretores: string[]; corretor_principal: string | null;
  pendencia: string | null; habilitado_em: string | null; exigencia_estado: string | null;
  assinaturas: string; pericia_em: string | null; avaliacao_em: string | null;
}

export function resumirMes(rows: Registro[]): ResumoCasos {
  const por_status: Record<string, number> = {};
  const por_ano: Record<string, number> = {};
  const por_pendencia: Record<string, number> = {};
  const tipos = new Map<string, LinhaResumo>();
  const cidades = new Map<string, LinhaResumo>();
  const assessores = new Map<string, LinhaResumo>();
  const indicadores = { habilitados: 0, exigencia_aberta: 0, exigencia_cumprida: 0, sem_assinatura: 0, pericia_agendada: 0, arquivo_morto: 0 };
  function somar(grupos: Map<string, LinhaResumo>, chave: string, status: string, rotulo = chave) {
    const linha: LinhaResumo = grupos.get(chave) ?? { chave: rotulo, total: 0, status: {} };
    linha.total++;
    linha.status[status] = (linha.status[status] ?? 0) + 1;
    grupos.set(chave, linha);
    return linha;
  }
  for (const r of rows) {
    const ano = r.recebido_em.slice(0, 4);
    por_ano[ano] = (por_ano[ano] ?? 0) + 1;
    por_status[r.status] = (por_status[r.status] ?? 0) + 1;
    if (r.pendencia) por_pendencia[r.pendencia] = (por_pendencia[r.pendencia] ?? 0) + 1;
    if (r.habilitado_em) indicadores.habilitados++;
    if (r.exigencia_estado === "aberta") indicadores.exigencia_aberta++;
    if (r.exigencia_estado === "cumprida") indicadores.exigencia_cumprida++;
    if (r.assinaturas === "faltando") indicadores.sem_assinatura++;
    if (r.pericia_em || r.avaliacao_em) indicadores.pericia_agendada++;
    if (r.status === "arquivo_morto") indicadores.arquivo_morto++;
    somar(tipos, r.tipo, r.status);
    somar(cidades, r.cidade_chave ?? "", r.status, r.cidade || "(sem cidade)");
    for (const nome of r.corretores?.length ? r.corretores : ["(SEM CONSULTOR)"]) {
      const linha = somar(assessores, nome, r.status);
      linha.principal = (linha.principal ?? 0) + Number(nome === r.corretor_principal);
    }
  }
  const ordenar = (mapa: Map<string, LinhaResumo>) => [...mapa.values()].sort((a, b) => b.total - a.total);
  return {
    total: rows.length, clientes: new Set(rows.map(r => r.cliente_id)).size, indicadores,
    por_status, por_ano, por_pendencia, sem_assinatura: indicadores.sem_assinatura,
    por_tipo: ordenar(tipos), por_corretor: ordenar(assessores), por_cidade: ordenar(cidades),
  };
}

export async function consultarResumo(db: Banco, f: FiltrosCasos, periodo: string | null) {
  if (!periodo) return db.rpc("cliente_casos_resumo", argsResumo(f));
  const rows: Registro[] = [];
  for (;;) {
    const consulta = db.from("cliente_casos")
      .select("cliente_id, recebido_em, status, tipo, cidade, cidade_chave, corretores, corretor_principal, pendencia, habilitado_em, exigencia_estado, assinaturas, pericia_em, avaliacao_em, clientes!inner(excluido_em)")
      .order("id").range(rows.length, rows.length + 999);
    const { data, error } = await aplicarFiltros(consulta, f, periodo);
    if (error) return { data: null, error };
    rows.push(...data as unknown as Registro[]);
    if (data.length < 1000) break;
  }
  return { data: resumirMes(rows), error: null };
}
