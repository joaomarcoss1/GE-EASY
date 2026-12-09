import { SETORES_PROCESSO } from "@/lib/constants";

/** Prazo de documentação ou de processo (exigência, perícia, avaliação, ficha, prazo livre), com o setor responsável. */
export interface PrazoOperacional {
  tipo: "exigencia" | "pericia" | "avaliacao" | "processo" | "ficha" | "documentacao";
  chave: string;
  data: string;
  titulo: string;
  detalhe: string | null;
  cliente_id: string;
  cliente_nome: string | null;
  caso_id: string | null;
  setor: string | null;
  /** a pessoa logada é responsável (setor ou pessoa ligada) */
  meu?: boolean;
}

export const PRAZO_TIPOS: { value: PrazoOperacional["tipo"]; label: string }[] = [
  { value: "exigencia", label: "Exigência do INSS" },
  { value: "pericia", label: "Perícia" },
  { value: "avaliacao", label: "Avaliação social" },
  { value: "processo", label: "Prazo do processo" },
  { value: "ficha", label: "Ficha de pendência/exigência" },
  { value: "documentacao", label: "Documentação do cadastro" },
];

export function rotuloSetor(setor: string | null | undefined): string {
  return SETORES_PROCESSO.find((s) => s.value === setor)?.label ?? "—";
}

export function rotuloTipoPrazo(tipo: string): string {
  return PRAZO_TIPOS.find((t) => t.value === tipo)?.label ?? "Prazo";
}

/** Título curto para agenda/Google: "Exigência do INSS · Maria". */
export function tituloPrazo(p: Pick<PrazoOperacional, "titulo" | "cliente_nome">): string {
  return p.cliente_nome ? `${p.titulo} · ${p.cliente_nome}` : p.titulo;
}

/** Texto do evento (sem dados sensíveis: só tipo, setor e o que fazer). */
export function descricaoPrazo(p: Pick<PrazoOperacional, "tipo" | "detalhe" | "setor">): string {
  return [rotuloTipoPrazo(p.tipo), p.detalhe, `Setor: ${rotuloSetor(p.setor)}`].filter(Boolean).join("\n");
}
