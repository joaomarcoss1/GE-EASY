import type { EventoLinha, TipoEvento } from "./pdf";

/** Regras puras da linha do tempo: cada registro do sistema vira um evento datado (testadas à parte). */

export interface Fontes {
  caso: {
    cliente_id: string; recebido_em: string | null; created_at: string; habilitado_em: string | null; habilitado_por: string | null;
    pendencia_cumprida_em: string | null; pendencia_cumprida_por: string | null; exigencia_cumprida_em: string | null; exigencia_cumprida_por: string | null;
    concedido_em: string | null; concedido_por: string | null; exigencia_prazo: string | null; pericia_em: string | null; avaliacao_em: string | null; protocolo_inss: string | null;
  };
  historico: { de: string | null; para: string; usuario_id: string | null; em: string }[];
  encaminhamentos: { para_setor: string; observacao: string | null; por: string | null; em: string }[];
  fichas: { numero: number; tipo: string | null; created_at: string; responsavel_id: string | null; encerrada_em: string | null; encerrada_por: string | null; destino: string | null; ficha_pendencia_itens: { secao: string; data: string; texto: string; criado_por: string | null }[] | null }[];
  documentos: { nome: string; categoria: string; created_at: string; enviado_por: string | null; marcado_enviado: boolean | null; marcado_enviado_em: string | null; marcado_enviado_por: string | null }[];
  dossies: { destino: string | null; created_at: string; gerado_por: string | null }[];
  notas: { tipo: string; descricao: string | null; created_at: string; autor_id: string | null }[];
  nome: (id: string | null) => string | null;
  status: (v: string | null) => string;
  setor: (v: string | null) => string;
}

/** Dia no fuso de São Paulo ("AAAA-MM-DD") de um timestamp ou de uma data. */
export const diaSP = (v: string) => (v.length <= 10 ? v : new Date(v).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }));

const CONTRATO = new Set(["contrato", "contrato_assinado", "procuracao", "contrato_procuracao"]);
const NOTAS: Record<string, string> = { nota: "Anotação", ligacao: "Ligação", whatsapp: "WhatsApp", email: "E-mail", visita: "Visita", reuniao: "Reunião" };

type Ev = EventoLinha & { quando: number };

/** Classifica uma troca de status do histórico. */
export function eventoDeStatus(de: string | null, para: string, status: (v: string | null) => string): { tipo: TipoEvento; titulo: string } {
  const seta = `${status(de)} → ${status(para)}`;
  if (para === "deferido") return { tipo: "deferido", titulo: "Benefício concedido" };
  if (para === "indeferido") return { tipo: "indeferido", titulo: "Benefício indeferido pelo INSS" };
  if (para === "habilitado") return { tipo: "habilitacao", titulo: "Habilitado no INSS" };
  if (para === "exigencia") return { tipo: "exigencia", titulo: "Exigência do INSS" };
  if (de === "exigencia") return { tipo: "exigencia", titulo: `Exigência resolvida: ${seta}` };
  if (de === "em_analise") return { tipo: "analise", titulo: `Análise concluída: ${seta}` };
  if (para === "pendencia") return { tipo: "pendencia", titulo: `Entrou em pendência: ${seta}` };
  if (de === "pendencia") return { tipo: "pendencia", titulo: `Pendência resolvida: ${seta}` };
  if (para === "habilitacao") return { tipo: "encaminhamento", titulo: "Enviado para habilitação" };
  return { tipo: "outro", titulo: `Situação alterada: ${seta}` };
}

export function montarEventos(f: Fontes): EventoLinha[] {
  const ev: Ev[] = [];
  const add = (quando: string, tipo: TipoEvento, titulo: string, detalhe?: string | null, por?: string | null) =>
    ev.push({ quando: new Date(quando.length <= 10 ? `${quando}T00:00:00-03:00` : quando).getTime(), data: diaSP(quando), tipo, titulo, detalhe: detalhe || null, por: por || null });
  const c = f.caso;

  // entrada (data em que chegou ao escritório) e lançamento no sistema, se for outro dia
  const entrada = c.recebido_em ?? diaSP(c.created_at);
  add(entrada, "entrada", "Processo recebido no escritório", c.recebido_em && c.recebido_em !== diaSP(c.created_at) ? `Lançado no sistema em ${diaSP(c.created_at).split("-").reverse().join("/")} (entrada retroativa).` : null);

  for (const h of f.historico) {
    if (!h.de) continue; // abertura = entrada
    const s = eventoDeStatus(h.de, h.para, f.status);
    const detalhe = s.tipo === "exigencia" && h.para === "exigencia" && c.exigencia_prazo ? `Prazo para cumprir: ${c.exigencia_prazo.split("-").reverse().join("/")}.` : s.tipo === "habilitacao" && c.protocolo_inss ? `Protocolo INSS ${c.protocolo_inss}.` : null;
    add(h.em, s.tipo, s.titulo, detalhe, f.nome(h.usuario_id));
  }

  // datas gravadas no processo que o histórico não mostra (planilha antiga, botões de conclusão)
  const tem = (tipo: TipoEvento, dia: string | null, palavra?: string) => !!dia && ev.some((e) => e.tipo === tipo && e.data === dia && (!palavra || e.titulo.includes(palavra)));
  if (c.habilitado_em && !tem("habilitacao", c.habilitado_em)) add(c.habilitado_em, "habilitacao", "Habilitado no INSS", c.protocolo_inss ? `Protocolo INSS ${c.protocolo_inss}.` : null, f.nome(c.habilitado_por));
  if (c.pendencia_cumprida_em && !tem("pendencia", c.pendencia_cumprida_em, "cumprida")) add(c.pendencia_cumprida_em, "pendencia", "Pendência cumprida", null, f.nome(c.pendencia_cumprida_por));
  if (c.exigencia_cumprida_em && !tem("exigencia", c.exigencia_cumprida_em, "cumprida")) add(c.exigencia_cumprida_em, "exigencia", "Exigência cumprida", null, f.nome(c.exigencia_cumprida_por));
  if (c.concedido_em && !tem("deferido", c.concedido_em)) add(c.concedido_em, "deferido", "Benefício concedido", null, f.nome(c.concedido_por));
  if (c.pericia_em) add(c.pericia_em, "outro", "Perícia médica (data marcada)");
  if (c.avaliacao_em) add(c.avaliacao_em, "outro", "Avaliação social (data marcada)");

  for (const e of f.encaminhamentos) add(e.em, "encaminhamento", `Encaminhado para ${f.setor(e.para_setor)}`, e.observacao ? `"${e.observacao}"` : null, f.nome(e.por));

  for (const fi of f.fichas) {
    const tipo: TipoEvento = fi.tipo === "exigencia" ? "exigencia" : "pendencia";
    const nome = `Ficha de ${tipo === "exigencia" ? "exigência" : "pendência"} nº ${fi.numero}`;
    add(fi.created_at, tipo, `${nome} aberta`, null, f.nome(fi.responsavel_id));
    for (const it of fi.ficha_pendencia_itens ?? []) add(it.data, tipo, `${nome}: ${it.secao === "retorno" ? "retorno" : "anotação"}`, it.texto, f.nome(it.criado_por));
    if (fi.encerrada_em) add(fi.encerrada_em, tipo, `${nome} encerrada`, fi.destino ? `Destino: ${fi.destino}.` : null, f.nome(fi.encerrada_por));
  }

  // documentos: um evento por dia (contrato/procuração à parte)
  const porDia = new Map<string, { contrato: string[]; outros: string[]; por: string | null; quando: string }>();
  for (const d of f.documentos) {
    const k = diaSP(d.created_at);
    const g = porDia.get(k) ?? { contrato: [], outros: [], por: f.nome(d.enviado_por), quando: d.created_at };
    (CONTRATO.has(d.categoria) ? g.contrato : g.outros).push(d.nome);
    porDia.set(k, g);
    if (d.marcado_enviado && d.marcado_enviado_em) add(d.marcado_enviado_em, "documento", "Documento marcado como entregue", d.nome, f.nome(d.marcado_enviado_por));
  }
  for (const g of porDia.values()) {
    if (g.contrato.length) add(g.quando, "contrato", "Contrato / procuração anexados", g.contrato.join(" · "), g.por);
    if (g.outros.length) add(g.quando, "documento", `${g.outros.length} documento(s) anexado(s)`, g.outros.slice(0, 12).join(" · ") + (g.outros.length > 12 ? ` · e mais ${g.outros.length - 12}` : ""), g.por);
  }

  for (const d of f.dossies) add(d.created_at, "documento", `Dossiê gerado${d.destino ? ` (${d.destino === "justica" ? "Justiça" : "INSS"})` : ""}`, null, f.nome(d.gerado_por));
  for (const n of f.notas) add(n.created_at, "outro", NOTAS[n.tipo] ?? "Registro", (n.descricao ?? "").slice(0, 300), f.nome(n.autor_id));

  return ev.sort((a, b) => a.quando - b.quando).map((e) => ({ data: e.data, tipo: e.tipo, titulo: e.titulo, detalhe: e.detalhe, por: e.por }));
}
