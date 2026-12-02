/**
 * Relatório de trabalho do funcionário (diário ou mensal), no formato da planilha que a equipe entrega à
 * administração: ITEM, NOME DO CLIENTE, CPF, SENHA INSS, SEMANA, CAUSA, PENDÊNCIAS, CORRETOR, RESOLUÇÃO,
 * AUTODECLARAÇÃO. Aqui ficam só as regras puras (período, títulos e texto das pendências), testadas à parte.
 */

export type TipoRelatorio = "dia" | "mes";

export const COLUNAS_RELATORIO = ["ITEM", "NOME DO CLIENTE", "CPF", "SENHA INSS", "SEMANA", "CAUSA", "PENDÊNCIAS", "CORRETOR", "RESOLUÇÃO", "AUTODECLARAÇÃO"] as const;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const dataValida = (v: string | null | undefined): v is string => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** Período do relatório: o dia escolhido ou o mês inteiro (até hoje, se for o mês corrente). */
export function periodoRelatorio(tipo: string | null | undefined, valor: string | null | undefined, hoje: string) {
  if (tipo === "mes") {
    const mes = valor && /^\d{4}-(0[1-9]|1[0-2])$/.test(valor) ? valor : hoje.slice(0, 7);
    const [a, m] = mes.split("-").map(Number);
    const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    const de = `${mes}-01`;
    const ate = ultimo > hoje && de <= hoje ? hoje : ultimo;
    return { tipo: "mes" as const, valor: mes, de, ate, titulo: `Relatório mensal — ${MESES[m - 1]}/${a}` };
  }
  const dia = dataValida(valor) ? valor : hoje;
  return { tipo: "dia" as const, valor: dia, de: dia, ate: dia, titulo: `Relatório diário — ${dia.split("-").reverse().join("/")}` };
}

/** Linhas de documentos viram uma só ("Anexou: RG, CPF, Comprovante"); o resto fica na ordem em que aconteceu. */
const AGRUPAR = ["Anexou", "Marcou como enviado"];
export function compactarPendencias(texto: string | null | undefined): string {
  const linhas = (texto ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const grupos = new Map<string, string[]>();
  const saida: (string | { grupo: string })[] = [];
  for (const l of linhas) {
    const i = l.indexOf(": ");
    const prefixo = i > 0 ? l.slice(0, i) : "";
    if (AGRUPAR.includes(prefixo)) {
      if (!grupos.has(prefixo)) {
        grupos.set(prefixo, []);
        saida.push({ grupo: prefixo });
      }
      const item = l.slice(i + 2);
      if (!grupos.get(prefixo)!.includes(item)) grupos.get(prefixo)!.push(item);
    } else if (!saida.includes(l)) saida.push(l);
  }
  return saida.map((x) => (typeof x === "string" ? x : `${x.grupo}: ${grupos.get(x.grupo)!.join(", ")}`)).join("\n");
}

export const dataBR = (v: string | null | undefined) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "");

export function cpfBR(v: string | null | undefined) {
  const d = (v ?? "").replace(/\D/g, "");
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return v ?? "";
}

/** Nome de arquivo: relatorio-mensal-vitoria-2026-11 / relatorio-diario-todos-2026-11-30 */
export function nomeArquivoRelatorio(tipo: TipoRelatorio, valor: string, funcionario: string) {
  const slug = funcionario.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "equipe";
  return `relatorio-${tipo === "mes" ? "mensal" : "diario"}-${slug}-${valor}`;
}
