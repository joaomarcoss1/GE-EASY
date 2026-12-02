"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FolderOpen, FolderTree, FolderUp, Loader2, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DOC_CATEGORIAS } from "@/lib/constants";
import { maskDocumento } from "@/lib/format";
import { cn } from "@/lib/cn";
import { optionLabel } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { buscarClienteParaPasta, localizarClientesDasPastas } from "@/lib/actions/pastas";
import { arquivoIgnorado, categoriaPeloCaminho, nomeNoSistema, partesDoCaminho, type ClienteBasico } from "@/lib/documentos/pasta";
import { arquivosArrastados, arquivosDoInput, emParalelo, enviarDocumentoCliente, type ArquivoComCaminho } from "./ler-pasta";
import { MAX_DOC_BYTES, resolveMime } from "./mime";

const MAX_ARQUIVOS = 1500;

interface Grupo {
  pasta: string;
  arquivos: ArquivoComCaminho[];
  cliente: ClienteBasico | null;
  por: "cpf" | "nome" | "provavel" | "manual" | null;
  pular: boolean;
  enviados: number;
  repetidos: number;
  erros: string[];
  estado: "aguardando" | "enviando" | "pronto";
}

const POR: Record<string, string> = { cpf: "pelo CPF", nome: "pelo nome", provavel: "nome parecido — confira", manual: "escolhido por você" };

/** Agrupa os arquivos pela pasta do nível `nivel` (1 = a pasta escolhida é do cliente; 2 = as subpastas são os clientes). */
function agrupar(lista: ArquivoComCaminho[], nivel: 1 | 2) {
  const grupos = new Map<string, ArquivoComCaminho[]>();
  let soltos = 0;
  for (const a of lista) {
    const p = partesDoCaminho(a.caminho);
    if (p.length <= nivel) { soltos++; continue; }
    const pasta = p[nivel - 1];
    if (!grupos.has(pasta)) grupos.set(pasta, []);
    grupos.get(pasta)!.push(a);
  }
  return { grupos, soltos };
}

/**
 * Importar pastas de clientes: escolhe (ou arrasta) a pasta de um cliente ou a pasta com as pastas de vários
 * clientes; o sistema reconhece de quem é cada pasta (CPF ou nome), organiza cada arquivo na categoria pelo nome ou
 * pela subpasta e envia tudo. O que já foi enviado antes (mesmo nome e tamanho) é pulado.
 */
export function ImportarPastas({ empresaId }: { empresaId: string }) {
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [nivel, setNivel] = useState<1 | 2>(1);
  const [info, setInfo] = useState<{ ignorados: number; soltos: number; corte: boolean } | null>(null);
  const [lendo, setLendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState<{ pasta: string; q: string; res: ClienteBasico[] } | null>(null);
  const pastaRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  async function receber(lista: ArquivoComCaminho[]) {
    setErro(null);
    const validos = lista.filter((a) => !arquivoIgnorado(a.caminho));
    const corte = validos.length > MAX_ARQUIVOS;
    const entrada = validos.slice(0, MAX_ARQUIVOS);
    if (!entrada.length) { setErro("Nenhum arquivo encontrado na pasta."); return; }
    const um = agrupar(entrada, 1);
    const dois = agrupar(entrada, 2);
    const nomes = [...new Set([...um.grupos.keys(), ...dois.grupos.keys()])];
    const r = await localizarClientesDasPastas(nomes);
    if (r.error || !r.pastas) { setErro(r.error ?? "Não foi possível localizar os clientes."); return; }
    const achado = new Map(r.pastas.map((p) => [p.pasta, p]));
    const acertos = (m: Map<string, ArquivoComCaminho[]>) => [...m.keys()].filter((k) => achado.get(k)?.cliente).length;
    // escolhe a leitura que reconhece mais clientes (pasta do cliente × pasta com várias pastas de clientes)
    const n: 1 | 2 = acertos(dois.grupos) > acertos(um.grupos) ? 2 : 1;
    const escolhido = n === 2 ? dois : um;
    setNivel(n);
    setInfo({ ignorados: lista.length - validos.length, soltos: escolhido.soltos, corte });
    setGrupos([...escolhido.grupos.entries()].map(([pasta, arquivos]) => {
      const a = achado.get(pasta);
      return { pasta, arquivos, cliente: a?.cliente ?? null, por: a?.por ?? null, pular: false, enviados: 0, repetidos: 0, erros: [], estado: "aguardando" as const };
    }).sort((x, y) => Number(!!y.cliente) - Number(!!x.cliente) || x.pasta.localeCompare(y.pasta)));
  }

  async function lerLista(fn: () => Promise<ArquivoComCaminho[]> | ArquivoComCaminho[]) {
    setLendo(true);
    try {
      await receber(await fn());
    } finally {
      setLendo(false);
    }
  }

  const mudar = (pasta: string, patch: Partial<Grupo>) => setGrupos((gs) => gs.map((g) => (g.pasta === pasta ? { ...g, ...patch } : g)));

  async function procurar(pasta: string, q: string) {
    setBusca({ pasta, q, res: busca?.pasta === pasta ? busca.res : [] });
    if (q.trim().length < 2) return;
    const res = await buscarClienteParaPasta(q);
    setBusca((b) => (b && b.pasta === pasta && b.q === q ? { ...b, res } : b));
  }

  async function enviarTudo() {
    const alvo = grupos.filter((g) => g.cliente && !g.pular && g.estado !== "pronto");
    if (!alvo.length) return;
    setEnviando(true);
    const supabase = createClient();
    let total = 0;
    for (const g of alvo) {
      mudar(g.pasta, { estado: "enviando", erros: [] });
      const { data } = await supabase.from("documentos").select("nome, tamanho").eq("cliente_id", g.cliente!.id).is("excluido_em", null).limit(3000);
      const existentes = new Set((data ?? []).map((d) => `${d.nome}|${d.tamanho}`));
      let enviados = 0;
      let repetidos = 0;
      const erros: string[] = [];
      const fila = g.arquivos.filter((a) => {
        const nome = nomeNoSistema(a.caminho, nivel);
        if (existentes.has(`${nome}|${a.file.size}`) || existentes.has(`${a.file.name}|${a.file.size}`)) { repetidos++; return false; }
        if (!resolveMime(a.file.name, a.file.type)) { erros.push(`${nome}: tipo não permitido`); return false; }
        if (!a.file.size || a.file.size > MAX_DOC_BYTES) { erros.push(`${nome}: ${a.file.size ? "maior que 25 MB" : "vazio"}`); return false; }
        return true;
      });
      await emParalelo(fila, 3, async (a) => {
        const nome = nomeNoSistema(a.caminho, nivel);
        const e = await enviarDocumentoCliente({ empresaId, clienteId: g.cliente!.id, file: a.file, nome, categoria: categoriaPeloCaminho(a.caminho, nivel) ?? "outros" });
        if (e) erros.push(`${nome}: ${e}`);
        else enviados++;
        mudar(g.pasta, { enviados, repetidos });
      });
      total += enviados;
      mudar(g.pasta, { estado: "pronto", enviados, repetidos, erros });
    }
    setEnviando(false);
    toast(total ? `${total} documento(s) enviados e organizados nos clientes.` : "Nada novo para enviar.");
  }

  const prontos = grupos.filter((g) => g.cliente && !g.pular && g.estado !== "pronto");
  const totalArquivos = prontos.reduce((a, g) => a + g.arquivos.length, 0);

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); if (!enviando) void lerLista(() => arquivosArrastados(e.dataTransfer, MAX_ARQUIVOS * 2)); }}
        className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-line bg-surface-2/50 px-6 py-10 text-center"
      >
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200">
          {lendo ? <Loader2 className="h-6 w-6 animate-spin" /> : <FolderTree className="h-6 w-6" />}
        </div>
        <p className="mt-3 text-sm font-semibold">{lendo ? "Lendo as pastas e procurando os clientes…" : "Arraste aqui a pasta de um cliente ou a pasta com as pastas de vários clientes"}</p>
        <p className="mt-1 max-w-xl text-xs text-muted">
          O sistema reconhece o cliente pelo CPF ou pelo nome da pasta (ex.: “JOÃO DA SILVA” ou “JOÃO DA SILVA - 123.456.789-00”),
          coloca cada arquivo na categoria pelo nome do arquivo ou da subpasta (RG, CPF, contrato, procuração, provas rurais…) e pula o que já foi enviado.
        </p>
        <button type="button" disabled={lendo || enviando} onClick={() => pastaRef.current?.click()}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60">
          <FolderUp className="h-4 w-4" /> Escolher pasta
        </button>
        <input ref={pastaRef} type="file" multiple className="hidden" {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(e) => { const f = e.target.files; if (f?.length) void lerLista(() => arquivosDoInput(f)); e.target.value = ""; }} />
      </div>

      {erro && <p className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="h-4 w-4" />{erro}</p>}

      {grupos.length > 0 && (
        <div className="rounded-2xl border border-line">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-sm">
            <span>
              <b>{grupos.length}</b> pasta(s) · <b>{grupos.filter((g) => g.cliente).length}</b> com cliente reconhecido
              {info?.ignorados ? ` · ${info.ignorados} arquivo(s) de sistema ignorado(s)` : ""}
              {info?.soltos ? ` · ${info.soltos} arquivo(s) fora de uma pasta de cliente (não enviados)` : ""}
              {info?.corte ? ` · só os primeiros ${MAX_ARQUIVOS} arquivos` : ""}
            </span>
            <button type="button" onClick={enviarTudo} disabled={enviando || !prontos.length}
              className="inline-flex items-center gap-2 rounded-xl bg-accent-600 px-4 py-2 text-sm font-bold text-white hover:bg-accent-700 disabled:opacity-50">
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderUp className="h-4 w-4" />}
              {enviando ? "Enviando…" : `Enviar ${totalArquivos} arquivo(s) de ${prontos.length} cliente(s)`}
            </button>
          </div>
          <ul className="divide-y divide-line">
            {grupos.map((g) => {
              const cats = new Map<string, number>();
              for (const a of g.arquivos) { const c = categoriaPeloCaminho(a.caminho, nivel) ?? "outros"; cats.set(c, (cats.get(c) ?? 0) + 1); }
              const resumo = [...cats.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${n} ${optionLabel(DOC_CATEGORIAS, c)}`).join(" · ");
              return (
                <li key={g.pasta} className={cn("px-4 py-3", g.pular && "opacity-50")}>
                  <div className="flex flex-col gap-2 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-start gap-1.5 break-words font-semibold"><FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />{g.pasta} <span className="font-normal text-muted">· {g.arquivos.length} arquivo(s)</span></p>
                      <p className="mt-0.5 text-xs text-muted">{resumo}</p>
                    </div>
                    <div className="min-w-0 lg:w-[26rem]">
                      {g.cliente ? (
                        <div className="flex items-start justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
                          <span className="min-w-0">
                            <Link href={`/clientes/${g.cliente.id}`} target="_blank" className="font-semibold hover:text-brand-600">{g.cliente.nome}</Link>
                            <span className={cn("block text-xs", g.por === "provavel" ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted")}>
                              {g.cliente.documento ? `${maskDocumento(g.cliente.documento)} · ` : ""}{POR[g.por ?? ""] ?? ""}
                            </span>
                          </span>
                          {g.estado === "aguardando" && !enviando && (
                            <button type="button" className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => { mudar(g.pasta, { cliente: null, por: null }); setBusca({ pasta: g.pasta, q: "", res: [] }); }}>trocar</button>
                          )}
                        </div>
                      ) : (
                        <div className="relative">
                          <label className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm dark:border-amber-800 dark:bg-amber-950/30">
                            <Search className="h-4 w-4 shrink-0 text-amber-700" />
                            <input value={busca?.pasta === g.pasta ? busca.q : ""} onChange={(e) => void procurar(g.pasta, e.target.value)} placeholder="Cliente não reconhecido — busque pelo nome ou CPF"
                              className="w-full bg-transparent outline-none placeholder:text-amber-800/70" disabled={enviando} />
                          </label>
                          {busca?.pasta === g.pasta && busca.res.length > 0 && (
                            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
                              {busca.res.map((c) => (
                                <li key={c.id}>
                                  <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => { mudar(g.pasta, { cliente: c, por: "manual" }); setBusca(null); }}>
                                    <b>{c.nome}</b> <span className="text-xs text-muted">{c.documento ? maskDocumento(c.documento) : "sem CPF"}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs lg:w-44 lg:justify-end">
                      {g.estado === "pronto" ? (
                        <span className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" /> {g.enviados} enviado(s){g.repetidos ? ` · ${g.repetidos} já existiam` : ""}</span>
                      ) : g.estado === "enviando" ? (
                        <span className="flex items-center gap-1 text-muted"><Loader2 className="h-4 w-4 animate-spin" /> {g.enviados}/{g.arquivos.length}</span>
                      ) : (
                        <button type="button" disabled={enviando} onClick={() => mudar(g.pasta, { pular: !g.pular })} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-muted hover:bg-surface-2">
                          <X className="h-3.5 w-3.5" /> {g.pular ? "Incluir" : "Não enviar"}
                        </button>
                      )}
                    </div>
                  </div>
                  {g.erros.length > 0 && (
                    <ul className="mt-2 list-disc pl-6 text-xs text-red-700 dark:text-red-300">
                      {g.erros.slice(0, 8).map((e) => <li key={e} className="break-all">{e}</li>)}
                      {g.erros.length > 8 && <li>… e mais {g.erros.length - 8}</li>}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
