import "server-only";
import { createClient } from "@/lib/supabase/server";
import { CASO_STATUS, SETORES_PROCESSO } from "@/lib/constants";
import { montarEventos, type Fontes } from "./eventos";
import type { DadosLinhaDoTempo } from "./pdf";

const rotulo = (lista: { value: string; label: string }[], v: string | null | undefined) => (v ? (lista.find((x) => x.value === v)?.label ?? v) : "—");
const cpfBR = (v: string | null | undefined) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : (v ?? "—");
};

/**
 * Junta todas as datas de um processo (pelo RLS de quem pede): processo, histórico de status, encaminhamentos, fichas,
 * documentos do cliente, dossiês e anotações. Devolve null se a pessoa não vê o processo.
 */
export async function carregarLinhaDoTempo(casoId: string, empresa: string, geradoPor: string): Promise<DadosLinhaDoTempo | null> {
  const supabase = await createClient();
  const { data: caso } = await supabase
    .from("cliente_casos")
    .select("id, cliente_id, tipo, status, setor, protocolo_inss, situacao_atual, recebido_em, created_at, habilitado_em, habilitado_por, pendencia_cumprida_em, pendencia_cumprida_por, exigencia_cumprida_em, exigencia_cumprida_por, concedido_em, concedido_por, exigencia_prazo, pericia_em, avaliacao_em, contrato_assinado, procuracao_assinada, assessores(nome), clientes!inner(nome, documento, data_nascimento, telefone, whatsapp, cidade, uf)")
    .eq("id", casoId)
    .maybeSingle();
  if (!caso) return null;
  const c = caso as unknown as Fontes["caso"] & {
    tipo: string; status: string; setor: string | null; protocolo_inss: string | null; situacao_atual: string | null;
    contrato_assinado: boolean | null; procuracao_assinada: boolean | null; assessores: { nome: string } | null;
    clientes: { nome: string; documento: string | null; data_nascimento: string | null; telefone: string | null; whatsapp: string | null; cidade: string | null; uf: string | null };
  };

  const [hist, enc, fichas, docs, dossies, notas, membros] = await Promise.all([
    supabase.from("cliente_casos_historico").select("de, para, usuario_id, em").eq("caso_id", casoId).order("em"),
    supabase.from("caso_encaminhamentos").select("para_setor, observacao, por, em").eq("caso_id", casoId).order("em"),
    supabase.from("fichas_pendencia").select("id, numero, tipo, created_at, responsavel_id, encerrada_em, encerrada_por, destino, ficha_pendencia_itens(secao, data, texto, criado_por)").eq("caso_id", casoId),
    supabase.from("documentos").select("nome, categoria, created_at, enviado_por, marcado_enviado, marcado_enviado_em, marcado_enviado_por").eq("cliente_id", c.cliente_id).is("excluido_em", null).order("created_at").limit(500),
    supabase.from("dossies").select("destino, created_at, gerado_por").eq("caso_id", casoId),
    supabase.from("interacoes").select("tipo, descricao, created_at, autor_id").eq("cliente_id", c.cliente_id).order("created_at", { ascending: false }).limit(60),
    supabase.from("membros").select("id, full_name"),
  ]);

  const nomes = new Map(((membros.data ?? []) as { id: string; full_name: string | null }[]).map((m) => [m.id, m.full_name ?? "—"]));
  const eventos = montarEventos({
    caso: c,
    historico: (hist.data ?? []) as Fontes["historico"],
    encaminhamentos: (enc.data ?? []) as Fontes["encaminhamentos"],
    fichas: (fichas.data ?? []) as unknown as Fontes["fichas"],
    documentos: (docs.data ?? []) as Fontes["documentos"],
    dossies: (dossies.data ?? []) as Fontes["dossies"],
    notas: (notas.data ?? []) as Fontes["notas"],
    nome: (id) => (id ? (nomes.get(id) ?? null) : null),
    status: (v) => rotulo(CASO_STATUS, v),
    setor: (v) => rotulo(SETORES_PROCESSO, v),
  });

  const contrato = [c.contrato_assinado ? "contrato assinado" : "contrato pendente", c.procuracao_assinada ? "procuração assinada" : "procuração pendente"].join(" · ");
  return {
    empresa,
    geradoPor,
    numero: `LT-${new Date().getFullYear()}-${casoId.slice(0, 8).toUpperCase()}`,
    cliente: {
      nome: c.clientes.nome,
      cpf: cpfBR(c.clientes.documento),
      nascimento: c.clientes.data_nascimento,
      telefone: c.clientes.whatsapp || c.clientes.telefone,
      cidade: [c.clientes.cidade, c.clientes.uf].filter(Boolean).join("/") || null,
      assessor: c.assessores?.nome ?? null,
    },
    processo: {
      tipo: c.tipo,
      protocolo: c.protocolo_inss,
      status: rotulo(CASO_STATUS, c.status),
      setor: rotulo(SETORES_PROCESSO, c.setor),
      situacao: c.situacao_atual,
      recebido: c.recebido_em ?? c.created_at.slice(0, 10),
      contrato: contrato.charAt(0).toUpperCase() + contrato.slice(1),
    },
    eventos,
  };
}
