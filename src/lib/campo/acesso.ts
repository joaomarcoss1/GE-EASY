import { can } from "@/lib/rbac";
import type { Profile } from "@/lib/types";

/** Quem pode abrir o app de campo: quem executa rotas, cadastra clientes, lança despesas ou bate ponto. */
export function podeUsarCampo(profile: Profile) {
  return can(profile, "rotas.executar") || can(profile, "clientes.write") || can(profile, "despesas.lancar") || can(profile, "ponto.registrar");
}
