"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/components/dashboard/fetch-all";
import { clienteDaPasta, type ClienteBasico } from "@/lib/documentos/pasta";
import { guard, limitar } from "./utils";

export interface PastaLocalizada {
  pasta: string;
  cliente: ClienteBasico | null;
  por: "cpf" | "nome" | "provavel" | null;
}

/**
 * Importar pastas de clientes: diz a qual cliente cada pasta pertence (CPF no nome da pasta, nome igual ou
 * provável). Só entram os clientes que a pessoa enxerga (RLS); a lixeira fica de fora.
 */
export async function localizarClientesDasPastas(pastas: string[]): Promise<{ error?: string; pastas?: PastaLocalizada[] }> {
  const g = await guard("clientes.write");
  if ("denied" in g) return { error: g.denied.error ?? "Sem permissão." };
  const v = z.array(z.string().trim().min(1).max(200)).max(1000).safeParse(pastas);
  if (!v.success) return { error: "Lista de pastas inválida." };
  const limite = await limitar("localizar_pastas", 60, 3600);
  if (limite) return { error: limite.error ?? "Muitas tentativas. Aguarde." };
  const supabase = await createClient();
  const clientes = await fetchAll<ClienteBasico>((from, to) =>
    supabase.from("clientes").select("id, nome, documento").is("excluido_em", null).order("nome").range(from, to), 50_000);
  return { pastas: [...new Set(v.data)].map((p) => {
    const c = clienteDaPasta(p, clientes);
    return { pasta: p, cliente: c?.cliente ?? null, por: c?.por ?? null };
  }) };
}

/** Busca rápida de cliente pelo nome ou CPF (para ligar à mão uma pasta que não foi reconhecida). */
export async function buscarClienteParaPasta(q: string): Promise<ClienteBasico[]> {
  const g = await guard("clientes.write");
  if ("denied" in g) return [];
  const termo = z.string().trim().min(2).max(80).safeParse(q);
  if (!termo.success) return [];
  const digitos = termo.data.replace(/\D/g, "");
  const supabase = await createClient();
  const nome = termo.data.replace(/[%_,()]/g, " ").trim();
  const filtro = digitos.length >= 5 ? `documento.ilike.%${digitos}%,nome.ilike.%${nome}%` : `nome.ilike.%${nome}%`;
  const { data } = await supabase.from("clientes").select("id, nome, documento").is("excluido_em", null).or(filtro).order("nome").limit(8);
  return (data ?? []) as ClienteBasico[];
}
