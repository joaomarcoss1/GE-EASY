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

/** Indicadores do dia/mês tirados das linhas do relatório (o que o sistema captou sozinho). */
export const INDICADORES = [
  { k: "processos_abertos", rotulo: "Processos abertos" },
  { k: "analises", rotulo: "Análises concluídas" },
  { k: "pendencias_cumpridas", rotulo: "Pendências cumpridas" },
  { k: "exigencias_cumpridas", rotulo: "Exigências cumpridas" },
  { k: "habilitacoes", rotulo: "Habilitações" },
  { k: "outros_status", rotulo: "Outras mudanças de status" },
  { k: "encaminhamentos", rotulo: "Encaminhamentos" },
  { k: "documentos", rotulo: "Documentos anexados" },
  { k: "documentos_marcados", rotulo: "Documentos marcados como enviados" },
  { k: "fichas", rotulo: "Anotações em fichas" },
  { k: "dossies", rotulo: "Dossiês gerados" },
  { k: "ligacoes", rotulo: "Ligações" },
  { k: "visitas", rotulo: "Visitas" },
  { k: "contatos", rotulo: "Anotações / WhatsApp / e-mail" },
] as const;
export type Indicador = (typeof INDICADORES)[number]["k"];
export type Contagem = Record<Indicador, number>;

export const contagemVazia = (): Contagem => Object.fromEntries(INDICADORES.map((i) => [i.k, 0])) as Contagem;

/** Itens de uma linha "Anexou: a, b, c" (o texto bruto do banco traz um documento por linha). */
const itens = (resto: string) => Math.max(1, resto.split(", ").filter(Boolean).length);

/** Classifica cada linha de atividade do relatório e soma em `c` (muta e devolve). */
export function contarAtividades(texto: string | null | undefined, c: Contagem = contagemVazia()): Contagem {
  for (const bruta of (texto ?? "").split("\n")) {
    const l = bruta.trim();
    if (!l) continue;
    const resto = l.slice(l.indexOf(": ") + 2);
    if (l.startsWith("Abriu o processo")) c.processos_abertos++;
    else if (l.startsWith("Habilitou o processo")) c.habilitacoes++;
    else if (l.startsWith("Status: ")) {
      const de = l.slice(8).split(" -> ")[0]?.trim();
      if (de === "Em análise") c.analises++;
      else if (de === "Pendência") c.pendencias_cumpridas++;
      else if (de === "Exigência") c.exigencias_cumpridas++;
      else c.outros_status++;
    } else if (l.startsWith("Encaminhou")) c.encaminhamentos++;
    else if (l.startsWith("Anexou: ")) c.documentos += itens(resto);
    else if (l.startsWith("Marcou como enviado: ")) c.documentos_marcados += itens(resto);
    else if (l.startsWith("Pendência resolvida")) c.pendencias_cumpridas++;
    else if (l.startsWith("Exigência resolvida")) c.exigencias_cumpridas++;
    else if (/^(Pendência|Exigência|Retorno): /.test(l)) c.fichas++;
    else if (l.startsWith("Gerou o dossiê")) c.dossies++;
    else if (l.startsWith("Ligação")) c.ligacoes++;
    else if (l.startsWith("Visita")) c.visitas++;
    else c.contatos++;
  }
  return c;
}

export function somarContagens(lista: Contagem[]): Contagem {
  const t = contagemVazia();
  for (const c of lista) for (const i of INDICADORES) t[i.k] += c[i.k];
  return t;
}

/** Só os indicadores com valor, na ordem do catálogo. */
export const indicadoresComValor = (c: Contagem) => INDICADORES.filter((i) => c[i.k] > 0).map((i) => ({ ...i, valor: c[i.k] }));

/** O que a pessoa informou no resumo do dia (trabalho que o sistema não registra sozinho). */
export interface ComplementoDia {
  data: string;
  ligacoes: number;
  visitas: number;
  ligacoes_sem_cadastro: string[];
  atividades: string | null;
  dificuldades: string | null;
}

const RESULTADO_LIGACAO: Record<string, string> = { atendeu: "atendeu", nao_atendeu: "não atendeu", agendou: "agendou", retornar: "pediu retorno", fechou: "fechou/cadastrou", numero_errado: "número errado" };

/** Linha do resumo do dia → complemento (ligações para quem não é cliente cadastrado ficam listadas pelo nome). */
export function complementoDoResumo(r: { data: string; ligacoes: number | null; visitas: number | null; ligacoes_detalhe: unknown; atividades: string | null; dificuldades: string | null }): ComplementoDia {
  const det = Array.isArray(r.ligacoes_detalhe) ? (r.ligacoes_detalhe as { cliente_id?: string | null; nome?: string; resultado?: string; obs?: string | null }[]) : [];
  return {
    data: r.data,
    ligacoes: r.ligacoes ?? 0,
    visitas: r.visitas ?? 0,
    ligacoes_sem_cadastro: det.filter((l) => !l.cliente_id && l.nome).map((l) => `${l.nome} (${RESULTADO_LIGACAO[l.resultado ?? ""] ?? l.resultado ?? ""}${l.obs ? ` - ${l.obs}` : ""})`),
    atividades: r.atividades?.trim() || null,
    dificuldades: r.dificuldades?.trim() || null,
  };
}

/** Texto do complemento para PDF/Excel: "18/12 · 12 ligação(ões) · Fora do sistema: ...". */
export function textoComplemento(c: ComplementoDia): string {
  const partes = [dataBR(c.data)];
  if (c.ligacoes) partes.push(`${c.ligacoes} ligação(ões) no dia`);
  if (c.visitas) partes.push(`${c.visitas} visita(s)/atendimento(s)`);
  if (c.ligacoes_sem_cadastro.length) partes.push(`Ligações sem cadastro: ${c.ligacoes_sem_cadastro.join("; ")}`);
  if (c.atividades) partes.push(`Fora do sistema: ${c.atividades}`);
  if (c.dificuldades) partes.push(`Dificuldades: ${c.dificuldades}`);
  return partes.join(" · ");
}

/** Total de ligações: o maior entre o declarado nos resumos e as registradas nos clientes (mesma regra da meta). */
export const totalLigacoes = (contagem: Contagem, extras: ComplementoDia[]) => Math.max(contagem.ligacoes, extras.reduce((a, e) => a + e.ligacoes, 0));

/** Contagem final: ligações e visitas = o maior entre o registrado no sistema e o declarado nos resumos do dia. */
export const comDeclarados = (contagem: Contagem, extras: ComplementoDia[]): Contagem => ({
  ...contagem,
  ligacoes: totalLigacoes(contagem, extras),
  visitas: Math.max(contagem.visitas, extras.reduce((a, e) => a + e.visitas, 0)),
});
