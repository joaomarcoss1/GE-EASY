import "server-only";
import { createClient } from "@/lib/supabase/server";
import { compactarPendencias, complementoDoResumo, contarAtividades, contagemVazia, type ComplementoDia, type Contagem } from "./formato";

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
  /** o que o sistema captou, por tipo (análises, documentos, encaminhamentos…) */
  contagem: Contagem;
  /** o que a pessoa completou no resumo do dia (ligações e trabalho fora do sistema) */
  extras: ComplementoDia[];
}

/**
 * Carrega o relatório pelo banco (`relatorio_trabalho`): o próprio, ou de outra pessoa / de todos com
 * metas.ver_equipe (o banco confere). Agrupa por funcionário, com as pendências já compactadas.
 */
export async function carregarRelatorioTrabalho(usuario: string | null, de: string, ate: string): Promise<{ grupos: RelatorioFuncionario[]; erro?: string }> {
  const supabase = await createClient();
  let resumos = supabase.from("resumos_diarios").select("usuario_id, data, ligacoes, visitas, ligacoes_detalhe, atividades, dificuldades").gte("data", de).lte("data", ate).order("data");
  if (usuario) resumos = resumos.eq("usuario_id", usuario);
  const [{ data, error }, { data: membros }, { data: complementos, error: erroResumos }] = await Promise.all([
    supabase.rpc("relatorio_trabalho", { p_usuario: usuario, p_de: de, p_ate: ate }),
    supabase.from("membros").select("id, full_name"),
    resumos,
  ]);
  if (error) {
    console.error("[relatorio-trabalho]", error.code, error.message);
    return { grupos: [], erro: error.code === "42501" || error.code === "22023" ? error.message : "Não foi possível gerar o relatório." };
  }
  if (erroResumos) console.error("[relatorio-trabalho] resumos", erroResumos.code, erroResumos.message);
  const nomes = new Map((membros ?? []).map((m) => [m.id as string, (m.full_name as string) || "—"]));
  const grupos = new Map<string, RelatorioFuncionario>();
  const grupo = (id: string) => {
    if (!grupos.has(id)) grupos.set(id, { usuario_id: id, nome: nomes.get(id) ?? "—", linhas: [], contagem: contagemVazia(), extras: [] });
    return grupos.get(id)!;
  };
  for (const l of (data ?? []) as LinhaTrabalho[]) {
    const g = grupo(l.usuario_id);
    contarAtividades(l.pendencias, g.contagem);
    g.linhas.push({ ...l, pendencias: compactarPendencias(l.pendencias) });
  }
  for (const r of (complementos ?? []) as (Parameters<typeof complementoDoResumo>[0] & { usuario_id: string })[]) {
    // pessoa fora da empresa ativa (lista de membros) não entra
    if (!nomes.has(r.usuario_id)) continue;
    grupo(r.usuario_id).extras.push(complementoDoResumo(r));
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
