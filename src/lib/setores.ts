import { createClient } from "@/lib/supabase/server";
import type { Option } from "@/lib/constants";

/** Pessoas ativas da equipe (para corrigir "habilitado por"); consultores externos ficam de fora. */
export async function pessoasEquipe(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("membros").select("id, full_name, active, role").eq("active", true).order("full_name");
  return ((data ?? []) as { id: string; full_name: string | null; role: string }[]).filter((m) => m.role !== "consultor_externo").map((m) => ({ value: m.id, label: m.full_name ?? "—" }));
}
import type { PessoasPorSetor } from "@/components/processos/encaminhar-button";

const DEPTO: Record<string, "analise" | "pendencias" | "exigencias" | "ajuizamento"> = { "Análise": "analise", "Pendências": "pendencias", "Exigências": "exigencias", "Ajuizamento": "ajuizamento" };

/**
 * Pessoas de cada setor para escolher no encaminhamento: membros ativos dos departamentos Análise, Pendências e
 * Exigências e Ajuizamento; no Comercial, quem habilita e os assessores com acesso ao sistema.
 */
export async function pessoasPorSetor(empresaId: string | null | undefined): Promise<PessoasPorSetor> {
  const supabase = await createClient();
  const [{ data: deps }, { data: hab }, { data: ass }, { data: membros }] = await Promise.all([
    supabase.from("departamento_membros").select("user_id, departamentos!inner(nome, ativo)").eq("ativo", true).in("departamentos.nome", Object.keys(DEPTO)),
    empresaId ? supabase.rpc("habilitadores", { p_empresa: empresaId }) : Promise.resolve({ data: [] }),
    supabase.from("assessores").select("user_id, nome").eq("ativo", true).not("user_id", "is", null),
    supabase.from("membros").select("id, full_name, active"),
  ]);
  const nome = new Map((membros ?? []).filter((m) => m.active !== false).map((m) => [m.id as string, m.full_name as string]));
  const out: PessoasPorSetor = { analise: [], pendencias: [], exigencias: [], comercial: [], ajuizamento: [] };
  const add = (setor: keyof PessoasPorSetor, id: string | null) => {
    if (!id || !nome.has(id)) return;
    const lista = out[setor]!;
    if (!lista.some((p) => p.id === id)) lista.push({ id, nome: nome.get(id)! });
  };
  for (const d of (deps ?? []) as unknown as { user_id: string; departamentos: { nome: string } | { nome: string }[] }[]) {
    const dep = Array.isArray(d.departamentos) ? d.departamentos[0] : d.departamentos;
    if (dep && DEPTO[dep.nome]) add(DEPTO[dep.nome], d.user_id);
  }
  for (const id of ((hab ?? []) as string[])) add("comercial", id);
  for (const a of (ass ?? []) as { user_id: string }[]) add("comercial", a.user_id);
  for (const k of Object.keys(out) as (keyof PessoasPorSetor)[]) out[k]!.sort((a, b) => a.nome.localeCompare(b.nome));
  return out;
}
