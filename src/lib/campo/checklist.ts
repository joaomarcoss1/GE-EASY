/**
 * Checklist do veículo (saída e chegada) — regras puras, usadas no app e na sincronização.
 * Fotos guiadas (painel + 4 lados), itens conferidos e avaria/dano (na saída = dano que o carro já tinha).
 */
export const FOTOS_CHECKLIST = [
  { campo: "foto", rotulo: "Painel (km e combustível)", obrigatoria: true },
  { campo: "foto_frente", rotulo: "Frente", obrigatoria: true },
  { campo: "foto_traseira", rotulo: "Traseira", obrigatoria: true },
  { campo: "foto_lat_esq", rotulo: "Lateral esquerda", obrigatoria: true },
  { campo: "foto_lat_dir", rotulo: "Lateral direita", obrigatoria: true },
] as const;

export const FOTOS_AVARIA = ["foto_avaria_1", "foto_avaria_2", "foto_avaria_3"] as const;

export const ITENS_CHECKLIST = [
  { chave: "pneus", rotulo: "Pneus sem dano e calibrados" },
  { chave: "estepe", rotulo: "Estepe" },
  { chave: "macaco_chave", rotulo: "Macaco e chave de roda" },
  { chave: "triangulo", rotulo: "Triângulo" },
  { chave: "documento", rotulo: "Documento do veículo (CRLV)" },
  { chave: "luzes", rotulo: "Faróis, setas e luz de freio" },
  { chave: "limpeza", rotulo: "Limpeza interna" },
] as const;

export type ChaveItem = (typeof ITENS_CHECKLIST)[number]["chave"];
export type SituacaoItem = "ok" | "problema";

export interface DadosChecklist {
  momento: "saida" | "chegada";
  km: number | null;
  kmSaida?: number | null;
  tanque: string;
  itens: Partial<Record<ChaveItem, SituacaoItem>>;
  observacao: string;
  avaria: "" | "sim" | "nao";
  avariaDescricao: string;
  temAssinatura: boolean;
  fotos: string[]; // campos com foto
}

/** Primeiro problema que impede registrar o checklist (null = pode registrar). */
export function validarChecklist(d: DadosChecklist): string | null {
  if (d.km == null || !Number.isFinite(d.km)) return "Informe a quilometragem do painel.";
  if (d.momento === "chegada" && d.kmSaida != null && d.km < d.kmSaida) return `A quilometragem de chegada não pode ser menor que a de saída (${d.kmSaida.toLocaleString("pt-BR")} km).`;
  if (!d.tanque) return "Informe o nível do tanque.";
  for (const f of FOTOS_CHECKLIST) if (f.obrigatoria && !d.fotos.includes(f.campo)) return `Tire a foto: ${f.rotulo}.`;
  for (const i of ITENS_CHECKLIST) if (!d.itens[i.chave]) return `Confira o item: ${i.rotulo}.`;
  const comProblema = ITENS_CHECKLIST.filter((i) => d.itens[i.chave] === "problema");
  if (comProblema.length && d.observacao.trim().length < 5) return `Explique na observação o problema em: ${comProblema.map((i) => i.rotulo).join(", ")}.`;
  if (!d.avaria) return d.momento === "saida" ? "Informe se o carro já tem algum dano antes de sair." : "Informe se houve avaria no veículo.";
  if (d.avaria === "sim") {
    if (d.avariaDescricao.trim().length < 10) return "Explique a avaria (mínimo 10 caracteres).";
    if (!d.fotos.some((f) => (FOTOS_AVARIA as readonly string[]).includes(f))) return "Tire ao menos uma foto da avaria.";
    if (!d.temAssinatura) return "Assine o relatório de avaria.";
  }
  return null;
}
