import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "@/lib/planilha/logo";

const PAGINA: [number, number] = [841.89, 595.28]; // A4 deitado
const M = 26;
const UTIL = PAGINA[0] - 2 * M;
const COR = { brand: rgb(0.176, 0.176, 0.514), accent: rgb(0.882, 0.31, 0.149), texto: rgb(0.09, 0.09, 0.23), muted: rgb(0.37, 0.37, 0.5), linha: rgb(0.82, 0.82, 0.9), zebra: rgb(0.957, 0.957, 0.98), branco: rgb(1, 1, 1) };
const TAM = 7.2;
const ALT_LINHA = 9;

// Helvetica do PDF usa WinAnsi (cp1252): troca o que não existe nela
const CP1252 = new Set(Array.from(new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 224 }, (_, i) => i + 32))));
const limpar = (t: string) => Array.from((t ?? "").replace(/\t/g, " ").replace(/→/g, "->")).map((c) => (c === "\n" || CP1252.has(c) ? c : "?")).join("");

function quebrar(texto: string, font: PDFFont, size: number, largura: number): string[] {
  const out: string[] = [];
  for (const par of limpar(texto).split("\n")) {
    let linha = "";
    for (const palavra of par.split(/\s+/).filter(Boolean)) {
      let p = palavra;
      while (font.widthOfTextAtSize(p, size) > largura) {
        let n = p.length - 1;
        while (n > 1 && font.widthOfTextAtSize(p.slice(0, n), size) > largura) n--;
        if (linha) { out.push(linha); linha = ""; }
        out.push(p.slice(0, n));
        p = p.slice(n);
      }
      const tentativa = linha ? `${linha} ${p}` : p;
      if (font.widthOfTextAtSize(tentativa, size) <= largura) linha = tentativa;
      else { out.push(linha); linha = p; }
    }
    out.push(linha);
  }
  return out.length ? out : [""];
}

export interface ColunaPdf<T> {
  titulo: string;
  /** peso da largura (as colunas dividem a largura útil da página na proporção dos pesos) */
  peso: number;
  valor: (linha: T, indice: number) => string;
  negrito?: boolean;
}

/**
 * PDF de uma lista em tabela (A4 deitado): logo, título, filtros e resumo no topo, cabeçalho repetido em cada
 * página, linhas zebradas e rodapé com quem gerou e a paginação.
 */
export async function gerarPdfTabela<T>(o: {
  titulo: string;
  empresa: string;
  geradoPor: string;
  filtros: string[];
  resumo: { rotulo: string; valor: number | string }[];
  colunas: ColunaPdf<T>[];
  linhas: T[];
}) {
  const doc = await PDFDocument.create();
  doc.setTitle(o.titulo);
  doc.setCreator("GE EASY");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const geradoEm = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const somaPesos = o.colunas.reduce((a, c) => a + c.peso, 0);
  const larg = o.colunas.map((c) => (c.peso / somaPesos) * UTIL);
  const xCol = larg.map((_, i) => M + larg.slice(0, i).reduce((a, b) => a + b, 0));
  const paginas: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const cabecalhoTabela = () => {
    const titulos = o.colunas.map((c, i) => quebrar(c.titulo, bold, 6.6, larg[i] - 5));
    const h = Math.max(...titulos.map((t) => t.length)) * 8 + 9;
    page.drawRectangle({ x: M, y: y - h, width: UTIL, height: h, color: COR.brand });
    page.drawRectangle({ x: M, y: y - h - 1.5, width: UTIL, height: 1.5, color: COR.accent });
    titulos.forEach((ls, i) => ls.forEach((t, k) => page.drawText(t, { x: xCol[i] + 3, y: y - 11 - k * 8, size: 6.6, font: bold, color: COR.branco })));
    y -= h + 4;
  };

  const novaPagina = (primeira: boolean) => {
    page = doc.addPage(PAGINA);
    paginas.push(page);
    const alto = PAGINA[1];
    page.drawImage(logo, { x: M, y: alto - M - 40, width: 94, height: 40 });
    page.drawText(limpar(o.titulo.toUpperCase()), { x: M + 110, y: alto - M - 14, size: 13, font: bold, color: COR.brand });
    page.drawText(limpar(`${o.empresa} · ${o.linhas.length} registro(s)`), { x: M + 110, y: alto - M - 29, size: 9, font, color: COR.muted });
    y = alto - M - 52;
    if (primeira) {
      const filtros = quebrar(`Filtros: ${o.filtros.length ? o.filtros.join(" · ") : "nenhum (todos os registros)"}`, font, 8, UTIL);
      filtros.forEach((t) => { page.drawText(t, { x: M, y, size: 8, font, color: COR.texto }); y -= 10; });
      if (o.resumo.length) {
        const resumo = quebrar(o.resumo.map((r) => `${r.rotulo}: ${r.valor}`).join("   ·   "), bold, 8, UTIL);
        resumo.forEach((t) => { page.drawText(t, { x: M, y, size: 8, font: bold, color: COR.brand }); y -= 10; });
      }
      y -= 4;
    }
    cabecalhoTabela();
  };

  novaPagina(true);
  if (!o.linhas.length) page.drawText(limpar("Nenhum registro com estes filtros."), { x: M + 4, y: y - 14, size: 9, font, color: COR.muted });
  o.linhas.forEach((l, i) => {
    const celulas = o.colunas.map((c, k) => quebrar(c.valor(l, i), c.negrito ? bold : font, TAM, larg[k] - 6));
    const h = Math.max(...celulas.map((x) => x.length)) * ALT_LINHA + 6;
    if (y - h < M + 18) novaPagina(false);
    if (i % 2) page.drawRectangle({ x: M, y: y - h, width: UTIL, height: h, color: COR.zebra });
    celulas.forEach((ls, c) => ls.forEach((t, k) => page.drawText(t, { x: xCol[c] + 3, y: y - 9 - k * ALT_LINHA, size: TAM, font: o.colunas[c].negrito ? bold : font, color: COR.texto })));
    page.drawLine({ start: { x: M, y: y - h }, end: { x: PAGINA[0] - M, y: y - h }, thickness: 0.4, color: COR.linha });
    y -= h;
  });

  paginas.forEach((p, i) => {
    p.drawText(limpar(`Gerado em ${geradoEm} por ${o.geradoPor} · GE EASY`), { x: M, y: 14, size: 7, font, color: COR.muted });
    const t = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(t, { x: PAGINA[0] - M - font.widthOfTextAtSize(t, 7), y: 14, size: 7, font, color: COR.muted });
  });
  return Buffer.from(await doc.save());
}
