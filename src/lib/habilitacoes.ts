import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/components/dashboard/fetch-all";

export interface Habilitacao {
  id: string;
  cliente_id: string;
  cliente: string;
  documento: string | null;
  tipo: string;
  status: string;
  corretor: string | null;
  protocolo_inss: string | null;
  situacao_atual: string | null;
  recebido_em: string | null;
  habilitado_em: string | null;
  /** quem habilitou (nome) */
  habilitado_por: string | null;
  /** feita: data da habilitação; a fazer: dia em que entrou na fila de habilitação */
  data: string;
  feita: boolean;
}

export interface MesHabilitacoes {
  mes: string; // AAAA-MM
  feitas: Habilitacao[];
  aFazer: Habilitacao[];
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`;

type Linha = {
  id: string; cliente_id: string; tipo: string; status: string; corretor: string | null; protocolo_inss: string | null; situacao_atual: string | null;
  recebido_em: string | null; habilitado_em: string | null; habilitado_por: string | null; updated_at: string; clientes: { nome: string; documento: string | null };
};

/**
 * Habilitações por mês: as feitas (pela data de habilitação) e as que serão feitas (processos "Para habilitação",
 * pelo mês em que entraram na fila). O RLS decide quais processos a pessoa enxerga.
 */
export async function carregarHabilitacoes(): Promise<{ meses: MesHabilitacoes[]; anos: string[] }> {
  const supabase = await createClient();
  const linhas = await fetchAll<Linha>((from, to) =>
    supabase.from("cliente_casos")
      .select("id, cliente_id, tipo, status, corretor, protocolo_inss, situacao_atual, recebido_em, habilitado_em, habilitado_por, updated_at, clientes!inner(nome, documento)")
      .or("habilitado_em.not.is.null,status.eq.habilitacao")
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: Linha[] | null; error: { message: string } | null }>, 20_000);

  // dia em que cada processo da fila entrou em "Para habilitação" (o mais recente)
  const fila = linhas.filter((l) => l.status === "habilitacao").map((l) => l.id);
  const entrada = new Map<string, string>();
  for (let i = 0; i < fila.length; i += 200) {
    const { data } = await supabase.from("cliente_casos_historico").select("caso_id, em").in("caso_id", fila.slice(i, i + 200)).eq("para", "habilitacao");
    for (const h of data ?? []) {
      const dia = new Date(h.em as string).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
      const atual = entrada.get(h.caso_id as string);
      if (!atual || dia > atual) entrada.set(h.caso_id as string, dia);
    }
  }

  const { data: membros } = await supabase.from("membros").select("id, full_name");
  const nomes = new Map((membros ?? []).map((m) => [m.id as string, (m.full_name as string) || "—"]));
  const porMes = new Map<string, MesHabilitacoes>();
  const pegar = (mes: string) => {
    if (!porMes.has(mes)) porMes.set(mes, { mes, feitas: [], aFazer: [] });
    return porMes.get(mes)!;
  };
  for (const l of linhas) {
    const base = {
      id: l.id, cliente_id: l.cliente_id, cliente: l.clientes.nome, documento: l.clientes.documento, tipo: l.tipo, status: l.status, corretor: l.corretor,
      protocolo_inss: l.protocolo_inss, situacao_atual: l.situacao_atual, recebido_em: l.recebido_em, habilitado_em: l.habilitado_em,
      habilitado_por: l.habilitado_por ? (nomes.get(l.habilitado_por) ?? "—") : null,
    };
    if (l.status === "habilitacao") {
      const data = entrada.get(l.id) ?? new Date(l.updated_at).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
      pegar(data.slice(0, 7)).aFazer.push({ ...base, data, feita: false });
    } else if (l.habilitado_em) {
      pegar(l.habilitado_em.slice(0, 7)).feitas.push({ ...base, data: l.habilitado_em, feita: true });
    }
  }
  const meses = [...porMes.values()].sort((a, b) => b.mes.localeCompare(a.mes));
  for (const m of meses) {
    m.feitas.sort((a, b) => b.data.localeCompare(a.data) || a.cliente.localeCompare(b.cliente));
    m.aFazer.sort((a, b) => a.data.localeCompare(b.data) || a.cliente.localeCompare(b.cliente));
  }
  return { meses, anos: [...new Set(meses.map((m) => m.mes.slice(0, 4)))].sort().reverse() };
}
