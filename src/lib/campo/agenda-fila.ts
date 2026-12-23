/**
 * Regras puras da fila offline do app de campo (testáveis sem navegador).
 * - Dependência: registros do mesmo cliente ou da mesma rota vão em ordem; os demais não esperam por eles.
 * - Nova tentativa: intervalo crescente (30 s, 1 min, 2 min … até 30 min), nunca desiste sozinha.
 * - Cliente duplicado: os registros feitos para o cliente novo passam para o cliente que já existia.
 */
export type TipoRegistro =
  | "pre_cadastro" | "documento" | "marcar_enviado" | "iniciar_rota" | "checkin" | "finalizar_rota" | "despesa" | "ponto" | "checklist" | "assinatura_rota";

/** Chave de ordem: registros com a mesma chave são enviados na ordem em que foram feitos. */
export function chaveDependencia(tipo: TipoRegistro, id: string, p: Record<string, unknown>): string | null {
  const s = (v: unknown) => (typeof v === "string" && v ? v : null);
  switch (tipo) {
    case "pre_cadastro":
      return `cli:${id}`;
    case "documento":
    case "marcar_enviado":
      return s(p.cliente_id) ? `cli:${p.cliente_id}` : null;
    case "iniciar_rota":
    case "checkin":
    case "finalizar_rota":
    case "checklist":
    case "assinatura_rota":
      return s(p.rota_id) ? `rota:${p.rota_id}` : null;
    case "despesa":
      return s(p.rota_id) ? `rota:${p.rota_id}` : null;
    case "ponto":
      return "ponto"; // entrada, intervalo e saída precisam chegar em ordem
    default:
      return null;
  }
}

const BASE_MS = 30_000;
const MAX_MS = 30 * 60_000;

/** Quando tentar de novo depois de `tentativas` falhas seguidas. */
export function proximaTentativa(tentativas: number, agora = Date.now()): string {
  const espera = Math.min(MAX_MS, BASE_MS * 2 ** Math.max(0, tentativas - 1));
  return new Date(agora + espera).toISOString();
}

/** Depois de quantas falhas o registro aparece como "precisa de atenção" (continua sendo tentado). */
export const TENTATIVAS_ATENCAO = 6;

/** Troca o cliente de um registro (cliente duplicado ou escolha manual). Devolve null se não se aplica. */
export function trocarCliente(tipo: TipoRegistro, p: Record<string, unknown>, de: string | null, para: string): Record<string, unknown> | null {
  if (tipo !== "documento" && tipo !== "marcar_enviado") return null;
  if (de !== null && p.cliente_id !== de) return null;
  const novo: Record<string, unknown> = { ...p, cliente_id: para };
  delete novo.storage_path; // o arquivo sobe de novo na pasta do cliente certo
  return novo;
}

/** Classifica a resposta do servidor para a fila. */
export type Desfecho =
  | { tipo: "concluido" }
  | { tipo: "retido" }
  | { tipo: "tentar_depois" }
  | { tipo: "revogado" }
  | { tipo: "sessao"; motivo: "entrar" | "bloqueio"; mensagem: string };

export function classificarResposta(http: number | null, json: { status?: string; mensagem?: string; error?: string } | null): Desfecho {
  if (http === null) return { tipo: "tentar_depois" };
  if (http === 410) return { tipo: "revogado" };
  if (http === 401) return { tipo: "sessao", motivo: "entrar", mensagem: json?.error ?? json?.mensagem ?? "Sessão expirada. Entre novamente." };
  if (http === 403) return { tipo: "sessao", motivo: "bloqueio", mensagem: json?.error ?? json?.mensagem ?? "Acesso bloqueado. Entre no sistema para resolver." };
  if (http >= 500 || !json?.status) return { tipo: "tentar_depois" };
  if (json.status === "rejeitado") return { tipo: "retido" };
  return { tipo: "concluido" };
}

/** Compara versões "1.2.10" numericamente: negativo se a < b. */
export function compararVersao(a: string, b: string): number {
  const pa = a.split(".").map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
