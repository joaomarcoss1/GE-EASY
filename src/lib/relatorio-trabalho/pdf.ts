import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "@/lib/planilha/logo";
import { COLUNAS_RELATORIO, comDeclarados, contagemVazia, cpfBR, dataBR, indicadoresComValor, textoComplemento } from "./formato";
import type { RelatorioFuncionario } from "./index";

const PAGINA: [number, number] = [841.89, 595.28]; // A4 deitado
const M = 26;
const COR = { brand: rgb(0.176, 0.176, 0.514), accent: rgb(0.882, 0.31, 0.149), texto: rgb(0.09, 0.09, 0.23), muted: rgb(0.37, 0.37, 0.5), linha: rgb(0.82, 0.82, 0.9), zebra: rgb(0.957, 0.957, 0.98), branco: rgb(1, 1, 1) };
// larguras das colunas (somam a largura útil da página)
const LARG = [26, 128, 66, 60, 38, 78, 216, 66, 56, 56];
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
      // palavra maior que a coluna: corta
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

/**
 * PDF do relatório de trabalho: uma seção por funcionário (nova página), com cabeçalho repetido em cada
 * página, linhas zebradas e o total no fim, como a planilha que a equipe entrega à administração.
 */
export async function gerarPdfRelatorio(o: { titulo: string; periodo: string; empresa: string; geradoPor: string; grupos: RelatorioFuncionario[]; comSenha: boolean }) {
  const doc = await PDFDocument.create();
  doc.setTitle(o.titulo);
  doc.setCreator("GE EASY");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));
  const geradoEm = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const paginas: PDFPage[] = [];

  let page!: PDFPage;
  let y = 0;
  const xCol = LARG.map((_, i) => M + LARG.slice(0, i).reduce((a, b) => a + b, 0));

  const cabecalhoTabela = () => {
    const titulos = COLUNAS_RELATORIO.map((c, i) => quebrar(c === "AUTODECLARAÇÃO" ? "AUTO- DECLARAÇÃO" : c, bold, 6.6, LARG[i] - 5));
    const h = Math.max(...titulos.map((t) => t.length)) * 8 + 9;
    page.drawRectangle({ x: M, y: y - h, width: PAGINA[0] - 2 * M, height: h, color: COR.brand });
    page.drawRectangle({ x: M, y: y - h - 1.5, width: PAGINA[0] - 2 * M, height: 1.5, color: COR.accent });
    titulos.forEach((ls, i) => ls.forEach((t, k) => page.drawText(t, { x: xCol[i] + 3, y: y - 11 - k * 8, size: 6.6, font: bold, color: COR.branco })));
    y -= h + 4;
  };

  const largura = PAGINA[0] - 2 * M;
  /** parágrafo corrido em toda a largura, com quebra de página (sem repetir o cabeçalho da tabela) */
  const paragrafo = (texto: string, f: PDFFont, size: number, cor = COR.texto, funcionario = "", total = 0) => {
    for (const t of quebrar(texto, f, size, largura - 8)) {
      if (y - size - 3 < M + 18) {
        novaPagina(funcionario, total, false);
      }
      page.drawText(t, { x: M + 4, y: y - size, size, font: f, color: cor });
      y -= size + 3;
    }
  };

  const novaPagina = (funcionario: string, total: number, comTabela = true) => {
    page = doc.addPage(PAGINA);
    paginas.push(page);
    const alto = PAGINA[1];
    page.drawImage(logo, { x: M, y: alto - M - 40, width: 94, height: 40 });
    page.drawText(limpar(o.titulo.toUpperCase()), { x: M + 110, y: alto - M - 14, size: 13, font: bold, color: COR.brand });
    page.drawText(limpar(`Funcionário(a): ${funcionario}`), { x: M + 110, y: alto - M - 29, size: 10.5, font: bold, color: COR.texto });
    page.drawText(limpar(`${o.empresa} · Período: ${o.periodo} · ${total} cliente(s)`), { x: M + 110, y: alto - M - 42, size: 8.5, font, color: COR.muted });
    y = alto - M - 56;
    if (comTabela) cabecalhoTabela();
  };

  const grupos = o.grupos.length ? o.grupos : [{ usuario_id: "", nome: "—", linhas: [], contagem: contagemVazia(), extras: [] }];
  for (const g of grupos) {
    novaPagina(g.nome, g.linhas.length, false);
    // resumo automático: o que o sistema captou, por tipo de trabalho
    const ind = indicadoresComValor(comDeclarados(g.contagem, g.extras));
    paragrafo("RESUMO AUTOMÁTICO (registrado pelo sistema)", bold, 8.5, COR.brand, g.nome, g.linhas.length);
    paragrafo(ind.length ? ind.map((i) => `${i.rotulo}: ${i.valor}`).join("   ·   ") : "Nenhuma atividade registrada no sistema neste período.", font, 8, COR.texto, g.nome, g.linhas.length);
    y -= 6;
    if (g.linhas.length) cabecalhoTabela();
    g.linhas.forEach((l, i) => {
      const valores = [
        String(i + 1), l.cliente_nome, cpfBR(l.cpf), o.comSenha ? (l.senha ?? "") : "", String(l.semana), l.causa,
        l.pendencias, l.corretor, dataBR(l.resolucao), dataBR(l.autodeclaracao),
      ];
      const linhas = valores.map((v, c) => quebrar(v, c === 1 ? bold : font, TAM, LARG[c] - 6));
      const h = Math.max(...linhas.map((x) => x.length)) * ALT_LINHA + 6;
      if (y - h < M + 18) {
        novaPagina(g.nome, g.linhas.length);
      }
      if (i % 2) page.drawRectangle({ x: M, y: y - h, width: PAGINA[0] - 2 * M, height: h, color: COR.zebra });
      linhas.forEach((ls, c) => ls.forEach((t, k) => page.drawText(t, { x: xCol[c] + 3, y: y - 9 - k * ALT_LINHA, size: TAM, font: c === 1 ? bold : font, color: COR.texto })));
      page.drawLine({ start: { x: M, y: y - h }, end: { x: PAGINA[0] - M, y: y - h }, thickness: 0.4, color: COR.linha });
      y -= h;
    });
    if (g.linhas.length) {
      const acoes = g.linhas.reduce((a, l) => a + l.acoes, 0);
      if (y < M + 34) novaPagina(g.nome, g.linhas.length, false);
      page.drawText(limpar(`Total: ${g.linhas.length} cliente(s) · ${acoes} registro(s) no sistema`), { x: M, y: y - 16, size: 9, font: bold, color: COR.brand });
      y -= 26;
    }
    // o que a pessoa completou no resumo do dia
    const extras = g.extras.filter((e) => textoComplemento(e) !== dataBR(e.data));
    if (extras.length) {
      y -= 4;
      paragrafo("COMPLETADO PELO(A) FUNCIONÁRIO(A) NO RESUMO DO DIA (ligações e trabalho fora do sistema)", bold, 8.5, COR.brand, g.nome, g.linhas.length);
      for (const e of extras) paragrafo(`• ${textoComplemento(e)}`, font, 7.6, COR.texto, g.nome, g.linhas.length);
    }
  }

  paginas.forEach((p, i) => {
    p.drawText(limpar(`Gerado em ${geradoEm} por ${o.geradoPor} · GE EASY`), { x: M, y: 14, size: 7, font, color: COR.muted });
    const t = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(t, { x: PAGINA[0] - M - font.widthOfTextAtSize(t, 7), y: 14, size: 7, font, color: COR.muted });
  });
  return Buffer.from(await doc.save());
}
