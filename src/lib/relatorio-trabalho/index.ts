import "server-only";
import { createClient } from "@/lib/supabase/server";
import { compactarPendencias } from "./formato";

export interface LinhaTrabalho {
  usuario_id: string;
  cliente_id: string;
  caso_id: string | null;
  cliente_nome: string;
  cpf: string | null;
  semana: number;
  primeira: string;
  causa: string;
  pendencias: string;
  corretor: string;
  resolucao: string | null;
  autodeclaracao: string | null;
  status_atual: string;
  acoes: number;
  senha?: string | null;
}

export interface RelatorioFuncionario {
  usuario_id: string;
  nome: string;
  linhas: LinhaTrabalho[];
}

/**
 * Carrega o relatório pelo banco (`relatorio_trabalho`): o próprio, ou de outra pessoa / de todos com
 * metas.ver_equipe (o banco confere). Agrupa por funcionário, com as pendências já compactadas.
 */
export async function carregarRelatorioTrabalho(usuario: string | null, de: string, ate: string): Promise<{ grupos: RelatorioFuncionario[]; erro?: string }> {
  const supabase = await createClient();
  const [{ data, error }, { data: membros }] = await Promise.all([
    supabase.rpc("relatorio_trabalho", { p_usuario: usuario, p_de: de, p_ate: ate }),
    supabase.from("membros").select("id, full_name"),
  ]);
  if (error) {
    console.error("[relatorio-trabalho]", error.code, error.message);
    return { grupos: [], erro: error.code === "42501" || error.code === "22023" ? error.message : "Não foi possível gerar o relatório." };
  }
  const nomes = new Map((membros ?? []).map((m) => [m.id as string, (m.full_name as string) || "—"]));
  const grupos = new Map<string, RelatorioFuncionario>();
  for (const l of (data ?? []) as LinhaTrabalho[]) {
    if (!grupos.has(l.usuario_id)) grupos.set(l.usuario_id, { usuario_id: l.usuario_id, nome: nomes.get(l.usuario_id) ?? "—", linhas: [] });
    grupos.get(l.usuario_id)!.linhas.push({ ...l, pendencias: compactarPendencias(l.pendencias) });
  }
  return { grupos: [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome)) };
}

/**
 * Senha INSS (gov) dos clientes do relatório, decifrada no servidor. Só chame depois de conferir a permissão de
 * ver a senha (clientes.write) e registre o acesso. O RLS decide quais clientes a pessoa enxerga.
 */
export async function senhasDosClientes(ids: string[]): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { decrypt } = await import("@/lib/crypto");
  const out = new Map<string, string>();
  const unicos = [...new Set(ids)];
  for (let i = 0; i < unicos.length; i += 200) {
    const { data } = await supabase.from("clientes").select("id, senha_gov_enc").in("id", unicos.slice(i, i + 200)).not("senha_gov_enc", "is", null);
    for (const c of data ?? []) {
      try {
        out.set(c.id as string, decrypt(c.senha_gov_enc as string));
      } catch {
        /* senha ilegível: fica em branco */
      }
    }
  }
  return out;
}
