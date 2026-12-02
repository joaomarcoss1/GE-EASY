"use client";
import { createClient } from "@/lib/supabase/client";
import { registerDocumento } from "@/lib/actions/documentos";
import { resolveMime, sanitizeFileName } from "./mime";

/** Arquivo com o caminho dentro da pasta escolhida ("JOAO/RG/frente.jpg"); arquivo solto = só o nome. */
export interface ArquivoComCaminho {
  file: File;
  caminho: string;
}

/** Arquivos escolhidos no seletor (de pasta usa webkitRelativePath). */
export function arquivosDoInput(lista: FileList | File[]): ArquivoComCaminho[] {
  return Array.from(lista).map((file) => ({ file, caminho: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }));
}

async function lerEntrada(e: FileSystemEntry, out: ArquivoComCaminho[], limite: number) {
  if (out.length >= limite) return;
  if (e.isFile) {
    const file = await new Promise<File>((ok, erro) => (e as FileSystemFileEntry).file(ok, erro));
    out.push({ file, caminho: e.fullPath.replace(/^\//, "") || file.name });
  } else if (e.isDirectory) {
    const leitor = (e as FileSystemDirectoryEntry).createReader();
    // readEntries devolve em lotes: lê até acabar
    for (;;) {
      const lote = await new Promise<FileSystemEntry[]>((ok, erro) => leitor.readEntries(ok, erro));
      if (!lote.length) break;
      for (const x of lote) await lerEntrada(x, out, limite);
    }
  }
}

/** Arquivos e pastas arrastados (entra em todas as subpastas). */
export async function arquivosArrastados(dt: DataTransfer, limite = 1000): Promise<ArquivoComCaminho[]> {
  const entradas = Array.from(dt.items ?? [])
    .map((i) => i.webkitGetAsEntry?.() ?? null)
    .filter((e): e is FileSystemEntry => !!e);
  if (!entradas.length) return arquivosDoInput(dt.files);
  const out: ArquivoComCaminho[] = [];
  for (const e of entradas) await lerEntrada(e, out, limite);
  return out;
}

/**
 * Envia um arquivo do cliente: vai direto do navegador ao Storage (RLS) e depois é registrado
 * (o servidor confere tamanho, tipo e conteúdo). Devolve o erro em texto ou null.
 */
export async function enviarDocumentoCliente(o: { empresaId: string; clienteId: string; file: File; nome: string; categoria: string }): Promise<string | null> {
  const supabase = createClient();
  const mime = resolveMime(o.file.name, o.file.type) ?? "application/octet-stream";
  const path = `empresas/${o.empresaId}/clientes/${o.clienteId}/${crypto.randomUUID()}-${sanitizeFileName(o.file.name)}`;
  const { error } = await supabase.storage.from("documentos").upload(path, o.file, { contentType: mime, upsert: false, cacheControl: "3600" });
  if (error) return error.message.includes("row-level security") ? "Sem permissão para este cliente" : "Falha no envio";
  const r = await registerDocumento({ cliente_id: o.clienteId, processo_id: null, storage_path: path, nome: o.nome, categoria: o.categoria });
  return r.ok ? null : (r.error ?? "Falha ao registrar");
}

/** Executa as tarefas com no máximo `n` ao mesmo tempo. */
export async function emParalelo<T>(itens: T[], n: number, tarefa: (item: T, i: number) => Promise<void>) {
  let proximo = 0;
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      await tarefa(itens[i], i);
    }
  }));
}
