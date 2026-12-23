"use client";
import { apagarTudo, cifrar, decifrar, decifrarBytes, desbloqueado, gravar, idDoAparelho, listar, remover, type Cifrado } from "./local";
import { chaveDependencia, classificarResposta, proximaTentativa, trocarCliente, type TipoRegistro } from "./agenda-fila";
import { createClient } from "@/lib/supabase/client";

/** Acima disso o arquivo vai direto do aparelho ao Storage (o servidor só recebe até ~4 MB por requisição). */
const LIMITE_DIRETO = 2.8 * 1024 * 1024;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heif", "image/webp": "webp", "image/gif": "gif", "image/bmp": "bmp", "image/tiff": "tiff", "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "application/rtf": "rtf", "application/vnd.oasis.opendocument.text": "odt", "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/vnd.oasis.opendocument.spreadsheet": "ods", "text/plain": "txt", "text/csv": "csv" };

/**
 * Fila de sincronização do app de campo (modo offline): cada registro recebe um UUID no aparelho
 * (idempotência — reenviar não duplica), fica criptografado no IndexedDB e é enviado quando houver internet.
 * - Registros do mesmo cliente/rota vão em ordem; os outros não esperam por um que está falhando.
 * - Falha temporária: tenta de novo com intervalo crescente.
 * - Recusa do servidor: o registro vai para "retidos" com o motivo (com arquivo e tudo) — a pessoa pode
 *   tentar de novo, trocar o cliente ou descartar. Nada é apagado sem confirmação.
 */
export type TipoItem = TipoRegistro;

export interface ItemFila {
  id: string;
  tipo: TipoItem;
  criado_em: string;
  resumo: string;
  payload: Cifrado;
  arquivos: { campo: string; nome: string; mime: string; conteudo: Cifrado }[];
  tentativas: number;
  erro?: string;
  proxima_em?: string;
  /** só em retidos: quando e por que o servidor recusou */
  retido_em?: string;
  motivo?: string;
  cliente_id?: string | null;
}

export interface Historico {
  id: string;
  tipo: TipoItem;
  resumo: string;
  status: "ok" | "duplicado" | "rejeitado";
  mensagem: string;
  em: string;
  dados?: Record<string, unknown>;
}

const VERSAO_APP = "1.1.0";
export { VERSAO_APP };

export async function enfileirar(tipo: TipoItem, payload: Record<string, unknown> & { id: string }, resumo: string, arquivos: { campo: string; nome: string; blob: Blob }[] = []) {
  const item: ItemFila = {
    id: payload.id,
    tipo,
    criado_em: new Date().toISOString(),
    resumo,
    payload: await cifrar(payload),
    arquivos: await Promise.all(arquivos.map(async (a) => ({ campo: a.campo, nome: a.nome, mime: a.blob.type || "application/octet-stream", conteudo: await cifrar(await a.blob.arrayBuffer()) }))),
    tentativas: 0,
  };
  await gravar("fila", item);
  avisarMudanca();
  try {
    const reg = await navigator.serviceWorker?.ready;
    await (reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } })?.sync?.register("fila-campo");
  } catch {
    // sem Background Sync: o app envia ao voltar a conexão
  }
}

export const pendentes = async () => (await listar<ItemFila>("fila")).sort((a, b) => a.criado_em.localeCompare(b.criado_em));
export const retidos = async () => (await listar<ItemFila>("retidos")).sort((a, b) => a.criado_em.localeCompare(b.criado_em));
export const historico = async () => (await listar<Historico>("historico")).sort((a, b) => b.em.localeCompare(a.em)).slice(0, 100);

function avisarMudanca() {
  window.dispatchEvent(new Event("campo:fila"));
}

export interface ResultadoSync {
  enviados: number;
  falhas: number;
  restantes: number;
  retidos: number;
  revogado?: boolean;
  offline?: boolean;
  bloqueado?: boolean;
  sessao?: { motivo: "entrar" | "bloqueio"; mensagem: string };
}

let emAndamento: Promise<ResultadoSync> | null = null;

function plataforma() {
  const ua = navigator.userAgent;
  return /android/i.test(ua) ? "Android" : /iphone|ipad/i.test(ua) ? "iOS" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "macOS" : "Navegador";
}

async function lerResposta(res: Response | null) {
  if (!res) return null;
  return (await res.json().catch(() => null)) as { status?: Historico["status"]; mensagem?: string; error?: string; dados?: Record<string, unknown> } | null;
}

/** Troca, nos registros ainda na fila, o cliente novo pelo cliente que já existia (CPF repetido). */
async function remapearCliente(fila: ItemFila[], de: string, para: string) {
  for (const it of fila) {
    const p = await decifrar<Record<string, unknown>>(it.payload).catch(() => null);
    const novo = p ? trocarCliente(it.tipo, p, de, para) : null;
    if (!novo) continue;
    it.payload = await cifrar(novo);
    await gravar("fila", it);
  }
}

/**
 * Envia a fila (uma requisição por item). Só uma sincronização por vez.
 * `forcar`: ignora a espera entre tentativas (botão "Enviar agora").
 */
export function sincronizar(forcar = false): Promise<ResultadoSync> {
  if (emAndamento) return emAndamento;
  emAndamento = (async () => {
    const r: ResultadoSync = { enviados: 0, falhas: 0, restantes: 0, retidos: (await retidos()).length };
    const fila = await pendentes();
    const dispositivo = { id: await idDoAparelho(), nome: `${plataforma()} · ${navigator.userAgent.slice(0, 60)}`, plataforma: plataforma(), versao: VERSAO_APP, fila: fila.length + r.retidos };
    if (!navigator.onLine) return { ...r, restantes: fila.length, offline: true };
    // app bloqueado por PIN: sem a chave não dá para abrir os registros
    if (fila.length && !(await desbloqueado())) return { ...r, restantes: fila.length, bloqueado: true };
    // mesmo sem itens: registra o aparelho e confere a revogação e a sessão
    if (!fila.length) {
      const res = await fetch("/api/campo/sync", { method: "POST", body: formulario(dispositivo, null) }).catch(() => null);
      const d = classificarResposta(res?.status ?? null, await lerResposta(res));
      if (d.tipo === "revogado") return revogar(r);
      if (d.tipo === "sessao") return { ...r, sessao: { motivo: d.motivo, mensagem: d.mensagem } };
      return r;
    }
    const travadas = new Set<string>();
    const agora = new Date().toISOString();
    for (const item of fila) {
      let payload: Record<string, unknown>;
      try {
        payload = await decifrar<Record<string, unknown>>(item.payload);
      } catch {
        r.restantes++;
        continue;
      }
      const dep = chaveDependencia(item.tipo, item.id, payload);
      if ((dep && travadas.has(dep)) || (!forcar && item.proxima_em && item.proxima_em > agora)) {
        if (dep) travadas.add(dep);
        r.restantes++;
        continue;
      }
      let res: Response | null = null;
      try {
        const arquivos = await Promise.all(item.arquivos.map(async (a) => ({ ...a, blob: new Blob([await decifrarBytes(a.conteudo)], { type: a.mime }) })));
        // documento grande (ou que não é foto/PDF): sobe direto ao Storage com a sessão do usuário e o servidor só confere
        const doc = item.tipo === "documento" ? arquivos.find((a) => a.campo === "arquivo") : undefined;
        if (doc && (doc.blob.size > LIMITE_DIRETO || !["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"].includes(doc.mime)) && payload.empresa_id) {
          const caminho = `empresas/${payload.empresa_id}/clientes/${payload.cliente_id}/${item.id}.${EXT[doc.mime] ?? "bin"}`;
          const { error } = await createClient().storage.from("documentos").upload(caminho, doc.blob, { contentType: doc.mime, upsert: false });
          if (error && !/exist|duplicate/i.test(error.message)) {
            // recusa do armazenamento (tipo/tamanho/permissão): não adianta repetir — vai para retidos
            if (/mime|size|policy|row-level|permission|not allowed|too large/i.test(error.message)) {
              await reter(item, `O armazenamento recusou o arquivo: ${error.message}`, payload);
              r.retidos++;
              continue;
            }
            throw new Error(error.message);
          }
          payload.storage_path = caminho;
        }
        const fd = formulario(dispositivo, { id: item.id, tipo: item.tipo, payload });
        for (const a of arquivos) if (!(doc && payload.storage_path && a === doc)) fd.append(a.campo, a.blob, a.nome);
        res = await fetch("/api/campo/sync", { method: "POST", body: fd });
      } catch {
        res = null;
      }
      const json = await lerResposta(res);
      const d = classificarResposta(res?.status ?? null, json);
      if (d.tipo === "revogado") return revogar(r);
      if (d.tipo === "sessao") {
        // sessão vencida, 2FA ou troca de senha: nada é perdido, a pessoa só precisa entrar de novo
        r.restantes += fila.length - fila.indexOf(item);
        r.sessao = { motivo: d.motivo, mensagem: d.mensagem };
        break;
      }
      if (d.tipo === "tentar_depois") {
        const tentativas = item.tentativas + 1;
        await gravar("fila", { ...item, tentativas, proxima_em: proximaTentativa(tentativas), erro: json?.mensagem ?? (res ? `Servidor indisponível (${res.status})` : "Sem conexão com o servidor") });
        if (dep) travadas.add(dep);
        r.falhas++;
        r.restantes++;
        continue;
      }
      await gravar("historico", { id: item.id, tipo: item.tipo, resumo: item.resumo, status: json!.status!, mensagem: json?.mensagem ?? "", em: new Date().toISOString(), dados: json?.dados } satisfies Historico);
      if (d.tipo === "retido") {
        await reter(item, json?.mensagem ?? "Recusado pelo sistema.", payload);
        r.retidos++;
        continue;
      }
      await remover("fila", item.id);
      r.enviados++;
      // CPF já existia: os documentos feitos para o cliente novo passam para o cliente existente
      const existente = item.tipo === "pre_cadastro" && typeof json?.dados?.cliente_id === "string" ? json.dados.cliente_id : null;
      if (existente && existente !== item.id) await remapearCliente(fila.slice(fila.indexOf(item) + 1), item.id, existente);
    }
    avisarMudanca();
    return r;
  })().finally(() => {
    emAndamento = null;
  });
  return emAndamento;
}

/** Tira da fila e guarda em "retidos" (com os arquivos) para a pessoa decidir. */
async function reter(item: ItemFila, motivo: string, payload: Record<string, unknown>) {
  const cliente = typeof payload.cliente_id === "string" ? payload.cliente_id : null;
  await gravar("retidos", { ...item, retido_em: new Date().toISOString(), motivo, cliente_id: cliente, erro: undefined, proxima_em: undefined } satisfies ItemFila);
  await remover("fila", item.id);
}

/** Devolve um registro retido para a fila (opcionalmente com outro cliente). */
export async function reenviarRetido(id: string, novoCliente?: string) {
  const it = (await retidos()).find((x) => x.id === id);
  if (!it) return;
  let payload = it.payload;
  if (novoCliente) {
    const p = await decifrar<Record<string, unknown>>(it.payload);
    const novo = trocarCliente(it.tipo, p, null, novoCliente);
    if (novo) payload = await cifrar(novo);
  }
  const { retido_em: _r, motivo: _m, cliente_id: _c, ...resto } = it;
  void _r; void _m; void _c;
  await gravar("fila", { ...resto, payload, tentativas: 0, proxima_em: undefined, erro: undefined } satisfies ItemFila);
  await remover("retidos", id);
  avisarMudanca();
}

/** Descarta um registro retido (só com confirmação da pessoa). */
export async function descartarRetido(id: string) {
  await remover("retidos", id);
  avisarMudanca();
}

function formulario(dispositivo: Record<string, unknown>, item: Record<string, unknown> | null) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ dispositivo, item }));
  return fd;
}

async function revogar(r: ResultadoSync): Promise<ResultadoSync> {
  await apagarTudo();
  avisarMudanca();
  return { ...r, revogado: true };
}
