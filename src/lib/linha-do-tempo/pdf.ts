import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "@/lib/planilha/logo";

/**
 * Linha do tempo do processo (documento formal em PDF): logo, dados do cliente e do processo, resumo dos prazos
 * e cada data do processo em ordem (entrada, contrato, documentos, análise, pendências, exigências, encaminhamentos,
 * habilitação, decisão do INSS), com o intervalo entre elas e quem registrou.
 */

export type TipoEvento = "entrada" | "contrato" | "documento" | "analise" | "pendencia" | "exigencia" | "encaminhamento" | "habilitacao" | "deferido" | "indeferido" | "outro";

export interface EventoLinha {
  data: string; // AAAA-MM-DD ou ISO
  tipo: TipoEvento;
  titulo: string;
  detalhe?: string | null;
  por?: string | null;
}

export interface DadosLinhaDoTempo {
  empresa: string;
  numero: string; // código do documento
  geradoPor: string;
  cliente: { nome: string; cpf: string; nascimento?: string | null; telefone?: string | null; cidade?: string | null; assessor?: string | null };
  processo: { tipo: string; protocolo?: string | null; status: string; setor?: string | null; situacao?: string | null; recebido?: string | null; contrato?: string | null };
  eventos: EventoLinha[];
}

const PAG: [number, number] = [595.28, 841.89]; // A4 em pé
const M = 40;
const C = {
  brand: rgb(0.176, 0.176, 0.514), accent: rgb(0.882, 0.31, 0.149), texto: rgb(0.09, 0.09, 0.23), muted: rgb(0.4, 0.4, 0.52),
  linha: rgb(0.84, 0.84, 0.91), fundo: rgb(0.965, 0.965, 0.985), branco: rgb(1, 1, 1),
};
const COR_TIPO: Record<TipoEvento, RGB> = {
  entrada: rgb(0.176, 0.176, 0.514), contrato: rgb(0.42, 0.3, 0.75), documento: rgb(0.35, 0.45, 0.6), analise: rgb(0.05, 0.55, 0.8),
  pendencia: rgb(0.9, 0.6, 0.05), exigencia: rgb(0.85, 0.2, 0.2), encaminhamento: rgb(0.45, 0.45, 0.55), habilitacao: rgb(0.06, 0.6, 0.45),
  deferido: rgb(0.05, 0.55, 0.25), indeferido: rgb(0.7, 0.1, 0.1), outro: rgb(0.5, 0.5, 0.6),
};
const ROTULO_TIPO: Record<TipoEvento, string> = {
  entrada: "ENTRADA", contrato: "CONTRATO", documento: "DOCUMENTOS", analise: "ANÁLISE", pendencia: "PENDÊNCIA", exigencia: "EXIGÊNCIA",
  encaminhamento: "ENCAMINHAMENTO", habilitacao: "HABILITAÇÃO", deferido: "CONCEDIDO", indeferido: "INDEFERIDO", outro: "REGISTRO",
};

const CP1252 = new Set(Array.from(new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 224 }, (_, i) => i + 32))));
const limpar = (t: string) => Array.from((t ?? "").replace(/\t/g, " ").replace(/→/g, "->")).map((c) => (c === "\n" || CP1252.has(c) ? c : "?")).join("");

function quebrar(texto: string, font: PDFFont, size: number, largura: number): string[] {
  const out: string[] = [];
  for (const par of limpar(texto).split("\n")) {
    let linha = "";
    for (const p of par.split(/\s+/).filter(Boolean)) {
      const t = linha ? `${linha} ${p}` : p;
      if (font.widthOfTextAtSize(t, size) <= largura) linha = t;
      else { if (linha) out.push(linha); linha = p; }
    }
    out.push(linha);
  }
  return out.length ? out : [""];
}

export const dataBR = (v: string | null | undefined) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "—");
const dia = (v: string) => Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10)));
export const diasEntre = (a: string, b: string) => Math.round((dia(b) - dia(a)) / 86_400_000);
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

/** Resumo dos prazos: do recebimento até a análise, a habilitação e a decisão do INSS. */
export function resumoPrazos(eventos: EventoLinha[]) {
  const ord = [...eventos].sort((a, b) => a.data.localeCompare(b.data));
  const inicio = ord.find((e) => e.tipo === "entrada")?.data ?? ord[0]?.data;
  const primeiro = (t: TipoEvento[]) => ord.find((e) => t.includes(e.tipo))?.data ?? null;
  const ate = (d: string | null) => (inicio && d ? diasEntre(inicio, d) : null);
  const decisao = primeiro(["deferido", "indeferido"]);
  return [
    { rotulo: "Até a análise", dias: ate(primeiro(["analise"])) },
    { rotulo: "Até a habilitação", dias: ate(primeiro(["habilitacao"])) },
    { rotulo: decisao && ord.some((e) => e.tipo === "indeferido" && e.data === decisao) ? "Até o indeferimento" : "Até a concessão", dias: ate(decisao) },
    { rotulo: "Tempo total registrado", dias: inicio && ord.length ? diasEntre(inicio, ord[ord.length - 1].data) : null },
  ];
}

export async function gerarPdfLinhaDoTempo(o: DadosLinhaDoTempo): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Linha do tempo — ${o.cliente.nome}`);
  doc.setCreator("GE EASY");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const geradoEm = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const paginas: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const L = PAG[0] - 2 * M;
  const txt = (t: string, x: number, yy: number, size: number, f = font, color = C.texto) => page.drawText(limpar(t), { x, y: yy, size, font: f, color });

  const novaPagina = (continua: boolean) => {
    page = doc.addPage(PAG);
    paginas.push(page);
    const topo = PAG[1] - M;
    page.drawImage(logo, { x: M, y: topo - 42, width: 98, height: 42 });
    txt("LINHA DO TEMPO DO PROCESSO", M + 116, topo - 16, 15, bold, C.brand);
    txt(`${o.empresa}${continua ? " · continuação" : ""}`, M + 116, topo - 31, 9, font, C.muted);
    const cod = `Documento nº ${o.numero}`;
    txt(cod, PAG[0] - M - font.widthOfTextAtSize(cod, 8.5), topo - 16, 8.5, font, C.muted);
    page.drawRectangle({ x: M, y: topo - 54, width: L, height: 2, color: C.brand });
    page.drawRectangle({ x: M, y: topo - 57, width: L * 0.32, height: 3, color: C.accent });
    y = topo - 74;
  };

  const quadro = (titulo: string, campos: [string, string][], colunas = 2) => {
    const larg = L / colunas;
    const linhasCampos = Math.ceil(campos.length / colunas);
    const h = 22 + linhasCampos * 26;
    page.drawRectangle({ x: M, y: y - h, width: L, height: h, color: C.fundo, borderColor: C.linha, borderWidth: 0.8 });
    txt(titulo.toUpperCase(), M + 10, y - 14, 8.5, bold, C.brand);
    campos.forEach(([r, v], i) => {
      const cx = M + 10 + (i % colunas) * larg;
      const cy = y - 32 - Math.floor(i / colunas) * 26;
      txt(r, cx, cy, 7, font, C.muted);
      txt(quebrar(v || "—", bold, 9.5, larg - 16)[0], cx, cy - 11, 9.5, bold);
    });
    y -= h + 12;
  };

  novaPagina(false);
  quadro("Dados do cliente", [
    ["Nome", o.cliente.nome], ["CPF", o.cliente.cpf], ["Data de nascimento", dataBR(o.cliente.nascimento)], ["Telefone", o.cliente.telefone ?? "—"],
    ["Cidade/UF", o.cliente.cidade ?? "—"], ["Assessor", o.cliente.assessor ?? "—"],
  ]);
  quadro("Dados do processo", [
    ["Tipo de ação / benefício", o.processo.tipo], ["Protocolo INSS", o.processo.protocolo ?? "—"], ["Situação atual", o.processo.status],
    ["Setor", o.processo.setor ?? "—"], ["Recebido no escritório", dataBR(o.processo.recebido)], ["Contrato e procuração", o.processo.contrato ?? "—"],
    ["Estado no INSS", o.processo.situacao ?? "—"],
  ]);

  // resumo dos prazos (cartões)
  const resumo = resumoPrazos(o.eventos);
  const lc = (L - 3 * 8) / 4;
  resumo.forEach((r, i) => {
    const x = M + i * (lc + 8);
    page.drawRectangle({ x, y: y - 46, width: lc, height: 46, color: i === 3 ? C.brand : C.branco, borderColor: C.linha, borderWidth: 0.8 });
    txt(r.dias === null ? "—" : plural(r.dias, "dia", "dias"), x + 9, y - 22, 14, bold, i === 3 ? C.branco : C.brand);
    txt(r.rotulo, x + 9, y - 37, 7.5, font, i === 3 ? C.branco : C.muted);
  });
  y -= 64;

  txt("LINHA DO TEMPO", M, y, 10, bold, C.brand);
  txt(`${o.eventos.length} registro(s), em ordem cronológica`, M + 92, y, 8, font, C.muted);
  y -= 16;

  const xLinha = M + 92;
  const xTexto = xLinha + 16;
  const largTexto = PAG[0] - M - xTexto;
  const ord = [...o.eventos].sort((a, b) => a.data.localeCompare(b.data));
  ord.forEach((e, i) => {
    const titulo = quebrar(e.titulo, bold, 9.5, largTexto - 70);
    const det = e.detalhe ? quebrar(e.detalhe, font, 8.3, largTexto) : [];
    const por = e.por ? [`Registrado por ${e.por}`] : [];
    const h = 14 + titulo.length * 12 + det.length * 10.5 + por.length * 10 + 10;
    const intervalo = i > 0 ? diasEntre(ord[i - 1].data, e.data) : 0;
    if (y - h - (intervalo > 0 ? 14 : 0) < M + 40) novaPagina(true);
    if (intervalo > 0) {
      page.drawLine({ start: { x: xLinha, y: y + 4 }, end: { x: xLinha, y: y - 12 }, thickness: 1.2, color: C.linha, dashArray: [2, 2] });
      txt(`+ ${plural(intervalo, "dia", "dias")}`, M + 30, y - 7, 7.5, font, C.muted);
      y -= 14;
    }
    const cor = COR_TIPO[e.tipo];
    // data à esquerda
    txt(dataBR(e.data), M, y - 11, 9, bold);
    // linha e marcador
    if (i < ord.length - 1) page.drawLine({ start: { x: xLinha, y: y - 8 }, end: { x: xLinha, y: y - h }, thickness: 1.2, color: C.linha });
    page.drawCircle({ x: xLinha, y: y - 8, size: 5, color: cor, borderColor: C.branco, borderWidth: 1.5 });
    // etiqueta do tipo
    const rot = ROTULO_TIPO[e.tipo];
    const wr = bold.widthOfTextAtSize(rot, 6.5) + 10;
    page.drawRectangle({ x: PAG[0] - M - wr, y: y - 13, width: wr, height: 11, color: cor });
    txt(rot, PAG[0] - M - wr + 5, y - 9.5, 6.5, bold, C.branco);
    let yy = y - 11;
    for (const t of titulo) { txt(t, xTexto, yy, 9.5, bold); yy -= 12; }
    for (const t of det) { txt(t, xTexto, yy, 8.3, font); yy -= 10.5; }
    for (const t of por) { txt(t, xTexto, yy, 7.5, font, C.muted); yy -= 10; }
    y -= h;
  });

  // declaração e assinatura
  if (y < M + 120) novaPagina(true);
  y -= 10;
  page.drawLine({ start: { x: M, y }, end: { x: PAG[0] - M, y }, thickness: 0.6, color: C.linha });
  y -= 16;
  for (const t of quebrar(
    `Declaramos, para os devidos fins, que as datas e os registros acima foram extraídos do sistema de gestão do escritório, conforme lançados pela equipe no acompanhamento do processo de ${o.cliente.nome}, CPF ${o.cliente.cpf}. Datas do INSS dependem da informação lançada pela equipe e podem ser conferidas no protocolo indicado.`,
    font, 8.3, L)) { txt(t, M, y, 8.3, font, C.texto); y -= 11; }
  y -= 34;
  page.drawLine({ start: { x: PAG[0] / 2 - 110, y }, end: { x: PAG[0] / 2 + 110, y }, thickness: 0.6, color: C.texto });
  const ass = `Responsável — ${o.empresa}`;
  txt(ass, PAG[0] / 2 - font.widthOfTextAtSize(limpar(ass), 8) / 2, y - 11, 8, font, C.muted);

  paginas.forEach((p, i) => {
    p.drawText(limpar(`Gerado em ${geradoEm} por ${o.geradoPor} · GE EASY · Documento nº ${o.numero}`), { x: M, y: 22, size: 7, font, color: C.muted });
    const t = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(t, { x: PAG[0] - M - font.widthOfTextAtSize(t, 7), y: 22, size: 7, font, color: C.muted });
  });
  return Buffer.from(await doc.save());
}
