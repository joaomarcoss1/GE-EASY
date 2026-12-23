"use client";
/**
 * Banco local do app de campo (IndexedDB), com os dados e arquivos CRIPTOGRAFADOS (AES-GCM 256).
 * - Sem PIN: a chave é gerada no aparelho e não pode ser exportada.
 * - Com PIN: a chave fica guardada cifrada por uma chave derivada do PIN (PBKDF2); sem o PIN os dados não abrem.
 *   Bloquear o app tira a chave da memória.
 * Registros ainda não enviados (fila e retidos) nunca somem sozinhos: só a revogação do aparelho pela gestão
 * ou um "descartar" confirmado pela pessoa apagam esses registros.
 */
const NOME = "geeasy-campo";
const VERSAO = 2;
type Store = "fila" | "historico" | "retidos";

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const r = indexedDB.open(NOME, VERSAO);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("fila")) db.createObjectStore("fila", { keyPath: "id" });
      if (!db.objectStoreNames.contains("historico")) db.createObjectStore("historico", { keyPath: "id" });
      if (!db.objectStoreNames.contains("retidos")) db.createObjectStore("retidos", { keyPath: "id" });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}

async function op<T>(store: string, modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await abrir();
  return new Promise<T>((ok, falha) => {
    const tx = db.transaction(store, modo);
    const req = fn(tx.objectStore(store));
    req.onsuccess = () => ok(req.result as T);
    req.onerror = () => falha(req.error);
    tx.oncomplete = () => db.close();
  });
}

export const kvGet = <T>(k: string) => op<T | undefined>("kv", "readonly", (s) => s.get(k));
export const kvSet = (k: string, v: unknown) => op<IDBValidKey>("kv", "readwrite", (s) => s.put(v, k));
export const kvDel = (k: string) => op<undefined>("kv", "readwrite", (s) => s.delete(k));
export const listar = <T>(store: Store) => op<T[]>(store, "readonly", (s) => s.getAll());
export const gravar = (store: Store, v: unknown) => op<IDBValidKey>(store, "readwrite", (s) => s.put(v));
export const remover = (store: Store, id: string) => op<undefined>(store, "readwrite", (s) => s.delete(id));
const limparStore = (store: Store) => op<undefined>(store, "readwrite", (s) => s.clear());

interface ProprietarioLocal {
  usuarioId: string;
  empresaId: string;
}

/** Resultado da conferência do dono dos dados locais. */
export type SituacaoProprietario = "ok" | "pendente_outro";

/** Registros feitos em campo que ainda não chegaram ao sistema (fila + retidos). */
export async function pendentesDoAparelho(): Promise<number> {
  const [f, r] = await Promise.all([listar("fila").catch(() => []), listar("retidos").catch(() => [])]);
  return f.length + r.length;
}

/**
 * Garante que nenhum dado offline de outra conta seja exibido ou enviado por quem entrou agora.
 * - Aparelho sem dono registrado (versão anterior): o dono é descoberto pelo pacote local.
 * - Outra conta/empresa: sem envios pendentes, tudo é apagado; COM envios pendentes, nada é apagado e o app
 *   pede para entrar com a conta dona (ou descartar de forma explícita).
 */
export async function garantirProprietario(usuarioId: string, empresaId: string): Promise<SituacaoProprietario> {
  let atual = await kvGet<ProprietarioLocal>("proprietario");
  if (!atual) {
    const snap = await kvGet<Cifrado>("snapshot");
    const dono = snap ? await decifrar<{ usuario?: { id?: string }; empresa?: { id?: string } }>(snap).catch(() => null) : null;
    if (dono?.usuario?.id && dono.empresa?.id) atual = { usuarioId: dono.usuario.id, empresaId: dono.empresa.id };
  }
  if (atual && (atual.usuarioId !== usuarioId || atual.empresaId !== empresaId)) {
    if ((await pendentesDoAparelho()) > 0) {
      await kvSet("proprietario", atual);
      return "pendente_outro";
    }
    await apagarTudo();
  }
  await kvSet("proprietario", { usuarioId, empresaId } satisfies ProprietarioLocal);
  return "ok";
}

/** Apaga os dados pessoais do aparelho, mas guarda (cifrados) os registros ainda não enviados. */
async function apagarMenosPendentes() {
  await kvDel("snapshot").catch(() => undefined);
  await kvDel("rascunho_scanner").catch(() => undefined);
  await limparStore("historico").catch(() => undefined);
  try {
    const ks = await caches.keys();
    await Promise.all(ks.map((k) => caches.delete(k)));
  } catch {
    // sem caches no navegador
  }
}

/**
 * Saída da conta (menu ou inatividade): apaga os dados pessoais do aparelho. Envios ainda não sincronizados
 * ficam guardados (cifrados, com o dono registrado) para o próximo acesso da mesma pessoa.
 */
export async function limparAoSair() {
  if (!(await pendentesDoAparelho().catch(() => 0))) return apagarTudo();
  await apagarMenosPendentes();
}

// ------------------------------------------------------------------ chave dos dados
let chaveSessao: CryptoKey | null = null;

interface ChavePin {
  sal: Uint8Array;
  iv: Uint8Array;
  envolta: ArrayBuffer;
}

/** Erro lançado quando o app está bloqueado por PIN e a chave não está na memória. */
export class AppBloqueado extends Error {
  constructor() {
    super("App bloqueado: digite o PIN.");
  }
}

async function chave(): Promise<CryptoKey> {
  if (chaveSessao) return chaveSessao;
  const atual = await kvGet<CryptoKey>("chave");
  if (atual) return (chaveSessao = atual);
  if (await kvGet<ChavePin>("chave_pin")) throw new AppBloqueado();
  const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await kvSet("chave", k);
  return (chaveSessao = k);
}

/** A chave dos dados está disponível (sem PIN, ou com o PIN já digitado). */
export async function desbloqueado(): Promise<boolean> {
  if (chaveSessao) return true;
  if (await kvGet<CryptoKey>("chave")) return true;
  return !(await kvGet<ChavePin>("chave_pin"));
}

/** Tira a chave da memória (bloqueio por inatividade). */
export function bloquear() {
  chaveSessao = null;
}

export interface Cifrado {
  iv: Uint8Array;
  dados: ArrayBuffer;
}

async function cifrarCom(k: CryptoKey, conteudo: unknown): Promise<Cifrado> {
  const bytes = conteudo instanceof ArrayBuffer ? new Uint8Array(conteudo) : new TextEncoder().encode(JSON.stringify(conteudo));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, dados: await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, bytes) };
}
const decifrarCom = (k: CryptoKey, c: Cifrado) => crypto.subtle.decrypt({ name: "AES-GCM", iv: c.iv as BufferSource }, k, c.dados);

export async function cifrar(conteudo: unknown): Promise<Cifrado> {
  return cifrarCom(await chave(), conteudo);
}

export async function decifrarBytes(c: Cifrado): Promise<ArrayBuffer> {
  return decifrarCom(await chave(), c);
}

export async function decifrar<T>(c: Cifrado): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await decifrarBytes(c))) as T;
}

/** Recifra tudo o que está guardado (pacote, rascunho, fila e retidos) com uma chave nova. */
async function recifrarTudo(velha: CryptoKey, nova: CryptoKey) {
  const troca = async (c: Cifrado) => cifrarCom(nova, await decifrarCom(velha, c));
  for (const k of ["snapshot", "rascunho_scanner"]) {
    const c = await kvGet<Cifrado>(k);
    if (c) await kvSet(k, await troca(c));
  }
  for (const store of ["fila", "retidos"] as const) {
    const itens = await listar<{ payload: Cifrado; arquivos: { conteudo: Cifrado }[] }>(store);
    for (const it of itens) {
      const arquivos = [];
      for (const a of it.arquivos ?? []) arquivos.push({ ...a, conteudo: await troca(a.conteudo) });
      await gravar(store, { ...it, payload: await troca(it.payload), arquivos });
    }
  }
}

/** Identificador do aparelho (gerado uma vez; base da revogação remota). */
export async function idDoAparelho(): Promise<string> {
  let id = await kvGet<string>("dispositivo");
  if (!id) {
    id = crypto.randomUUID();
    await kvSet("dispositivo", id);
  }
  return id;
}

/** Apaga tudo o que o app guardou neste aparelho (revogação, troca de usuário ou descarte confirmado). */
export async function apagarTudo() {
  chaveSessao = null;
  await new Promise<void>((ok) => {
    const r = indexedDB.deleteDatabase(NOME);
    r.onsuccess = r.onerror = r.onblocked = () => ok();
  });
  try {
    const ks = await caches.keys();
    await Promise.all(ks.map((k) => caches.delete(k)));
    navigator.serviceWorker?.controller?.postMessage({ tipo: "limpar" });
  } catch {
    // sem caches no navegador: nada a apagar
  }
}

// ------------------------------------------------------------------ armazenamento persistente
/** Pede ao navegador para não apagar o banco local por falta de espaço (Android) ou por dias sem uso (iPhone). */
export async function pedirArmazenamentoPersistente(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function situacaoArmazenamento(): Promise<{ persistente: boolean; usadoMb: number | null; livreMb: number | null }> {
  try {
    const persistente = (await navigator.storage?.persisted?.()) ?? false;
    const e = await navigator.storage?.estimate?.();
    const mb = (n?: number) => (n == null ? null : Math.round(n / 1024 / 1024));
    return { persistente, usadoMb: mb(e?.usage), livreMb: e?.quota != null && e.usage != null ? mb(e.quota - e.usage) : null };
  } catch {
    return { persistente: false, usadoMb: null, livreMb: null };
  }
}

// ------------------------------------------------------------------ PIN de desbloqueio
export const PIN_MINIMO = 6;
const ITERACOES = 210_000; // PBKDF2-SHA-512 (recomendação OWASP)

interface PinInfo {
  erros: number;
  /** formato antigo: só conferia o hash (a chave não dependia do PIN) */
  sal?: Uint8Array;
  hash?: string;
}

async function chaveDoPin(pin: string, sal: Uint8Array, iteracoes = ITERACOES): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal as BufferSource, iterations: iteracoes, hash: "SHA-512" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function hashAntigo(pin: string, sal: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: sal as BufferSource, iterations: 150_000, hash: "SHA-256" }, base, 256);
  return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Define (ou troca) o PIN. O app precisa estar desbloqueado. Gera uma chave nova, recifra o que está guardado
 * e guarda a chave cifrada pelo PIN.
 */
export async function definirPin(pin: string) {
  if (pin.length < PIN_MINIMO) throw new Error(`O PIN precisa ter pelo menos ${PIN_MINIMO} números.`);
  const velha = await chave();
  const crua = crypto.getRandomValues(new Uint8Array(32));
  const nova = await crypto.subtle.importKey("raw", crua, "AES-GCM", false, ["encrypt", "decrypt"]);
  await recifrarTudo(velha, nova);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const envolta = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await chaveDoPin(pin, sal), crua);
  crua.fill(0);
  await kvSet("chave_pin", { sal, iv, envolta } satisfies ChavePin);
  await kvDel("chave");
  await kvSet("pin", { erros: 0 } satisfies PinInfo);
  chaveSessao = nova;
}

/** Remove o PIN: volta a uma chave guardada só no aparelho (o app precisa estar desbloqueado). */
export async function removerPin() {
  const velha = await chave();
  const nova = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await recifrarTudo(velha, nova);
  await kvSet("chave", nova);
  await kvDel("chave_pin");
  await kvDel("pin");
  chaveSessao = nova;
}

export async function temPin() {
  return !!(await kvGet("pin"));
}

/** PIN no formato antigo (4 a 8 números, chave independente do PIN): pede para criar um novo. */
export async function pinAntigo() {
  const p = await kvGet<PinInfo>("pin");
  return !!p?.hash;
}

/**
 * Confere o PIN e, se certo, coloca a chave na memória. Cinco erros seguidos apagam os dados pessoais do
 * aparelho; os registros ainda não enviados continuam guardados (ilegíveis sem o PIN) para quando a pessoa
 * entrar de novo com a senha.
 */
export async function conferirPin(pin: string): Promise<"ok" | "erro" | "apagado"> {
  const p = await kvGet<PinInfo>("pin");
  if (!p) return "ok";
  let certo = false;
  if (p.hash && p.sal) {
    certo = (await hashAntigo(pin, p.sal)) === p.hash;
  } else {
    const cp = await kvGet<ChavePin>("chave_pin");
    if (cp) {
      try {
        const crua = await crypto.subtle.decrypt({ name: "AES-GCM", iv: cp.iv as BufferSource }, await chaveDoPin(pin, cp.sal), cp.envolta);
        chaveSessao = await crypto.subtle.importKey("raw", crua, "AES-GCM", false, ["encrypt", "decrypt"]);
        new Uint8Array(crua).fill(0);
        certo = true;
      } catch {
        certo = false;
      }
    }
  }
  if (certo) {
    await kvSet("pin", { ...p, erros: 0 });
    return "ok";
  }
  if (p.erros + 1 >= 5) {
    if (p.hash) {
      // formato antigo: a chave não depende do PIN, então os dados não podem ficar
      await apagarTudo();
    } else {
      await apagarMenosPendentes();
      await kvSet("pin", { erros: 0 } satisfies PinInfo);
      chaveSessao = null;
    }
    return "apagado";
  }
  await kvSet("pin", { ...p, erros: p.erros + 1 });
  return "erro";
}
