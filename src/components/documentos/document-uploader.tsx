"use client";
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CloudUpload, FolderUp, Loader2, AlertTriangle, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { registerDocumento } from "@/lib/actions/documentos";
import { DOC_CATEGORIAS } from "@/lib/constants";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { DOC_ACCEPT, MAX_DOC_BYTES, formatBytes, resolveMime, sanitizeFileName } from "./mime";
import { arquivoIgnorado, categoriaPeloCaminho, nomeNoSistema, partesDoCaminho, pastaPareceDoCliente } from "@/lib/documentos/pasta";
import { arquivosArrastados, arquivosDoInput, emParalelo, enviarDocumentoCliente, type ArquivoComCaminho } from "./ler-pasta";
import { optionLabel } from "@/components/ui/badge";

type Status = "pendente" | "enviando" | "registrando" | "concluido" | "erro" | "repetido";
interface Item {
  key: string;
  file: File;
  /** nome no sistema: o caminho dentro da pasta do cliente ("RG/frente.jpg") */
  nome: string;
  /** categoria sugerida pelo nome do arquivo ou da subpasta */
  sugerida: string | null;
  status: Status;
  error?: string;
}

const MAX_FILES = 300;

const STATUS_LABEL: Record<Status, string> = {
  pendente: "Na fila",
  enviando: "Enviando…",
  registrando: "Registrando…",
  concluido: "Concluído",
  erro: "Erro",
  repetido: "Já está no sistema (não será enviado)",
};

/**
 * Área de envio (arrastar e soltar arquivos ou a pasta inteira do cliente). O arquivo vai direto do navegador ao
 * Storage (RLS) e depois é registrado. Numa pasta, cada arquivo recebe a categoria pelo nome ou pela subpasta, o
 * nome no sistema guarda as subpastas, e o que já foi enviado antes (mesmo nome e tamanho) é pulado.
 */
export function DocumentUploader({ empresaId, clienteId, processoId, clienteNome, clienteDocumento }: {
  empresaId: string; clienteId?: string | null; processoId?: string | null; clienteNome?: string | null; clienteDocumento?: string | null;
}) {
  const [items, setItems] = useState<Item[]>([]);
  // "auto": cada arquivo recebe a categoria pelo nome (ex.: "contrato e procuração"); sem pista, "Outros"
  const [categoria, setCategoria] = useState(processoId ? "peticao" : "auto");
  const categoriaDe = (i: Item) => (categoria === "auto" ? (i.sugerida ?? "outros") : categoria);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [aviso, setAviso] = useState<{ pasta: string; ignorados: number; limite: boolean } | null>(null);
  const [pastaEstranha, setPastaEstranha] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const pastaRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const toast = useToast();
  const aceitaPasta = !!processoId || !!clienteId;

  const addFiles = useCallback(
    async (lista: ArquivoComCaminho[]) => {
      const validos = lista.filter((a) => !arquivoIgnorado(a.caminho));
      const ignorados = lista.length - validos.length;
      const limite = validos.length > MAX_FILES;
      const entrada = validos.slice(0, MAX_FILES);
      // pasta = primeira parte do caminho quando os arquivos vieram de uma pasta
      const raiz = entrada.find((a) => partesDoCaminho(a.caminho).length > 1);
      const pasta = raiz ? partesDoCaminho(raiz.caminho)[0] : "";
      setAviso(pasta || ignorados || limite ? { pasta, ignorados, limite } : null);
      if (pasta) setCategoria("auto");
      setPastaEstranha(pasta && clienteNome && !pastaPareceDoCliente(pasta, { nome: clienteNome, documento: clienteDocumento ?? null }) ? pasta : null);

      // o que já está no sistema (mesmo nome e tamanho) não é enviado de novo
      let existentes = new Set<string>();
      if ((clienteId || processoId) && entrada.length) {
        const base = createClient().from("documentos").select("nome, tamanho").is("excluido_em", null).limit(2000);
        const { data } = await (processoId ? base.eq("processo_id", processoId) : base.eq("cliente_id", clienteId!));
        existentes = new Set((data ?? []).map((d) => `${d.nome}|${d.tamanho}`));
      }
      setItems((prev) => {
        const keep = prev.filter((i) => i.status !== "concluido");
        const vistos = new Set(keep.map((i) => `${i.nome}|${i.file.size}`));
        const next: Item[] = [];
        for (const a of entrada) {
          const nome = partesDoCaminho(a.caminho).length > 1 ? nomeNoSistema(a.caminho) : a.file.name.slice(0, 255);
          const chave = `${nome}|${a.file.size}`;
          if (vistos.has(chave)) continue;
          vistos.add(chave);
          const mime = resolveMime(a.file.name, a.file.type);
          const error = !mime ? "Tipo não permitido" : a.file.size > MAX_DOC_BYTES ? "Maior que 25 MB" : a.file.size === 0 ? "Arquivo vazio" : undefined;
          const repetido = !error && (existentes.has(chave) || existentes.has(`${a.file.name}|${a.file.size}`));
          next.push({ key: crypto.randomUUID(), file: a.file, nome, sugerida: categoriaPeloCaminho(a.caminho), status: error ? "erro" : repetido ? "repetido" : "pendente", error });
        }
        return [...keep, ...next].slice(-MAX_FILES);
      });
    },
    [clienteId, processoId, clienteNome, clienteDocumento],
  );

  const update = (key: string, patch: Partial<Item>) => setItems((s) => s.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function enviarDoProcesso(item: Item) {
    const supabase = createClient();
    const mime = resolveMime(item.file.name, item.file.type) ?? "application/octet-stream";
    const path = `empresas/${empresaId}/processos/${processoId}/${crypto.randomUUID()}-${sanitizeFileName(item.file.name)}`;
    const { error: upError } = await supabase.storage.from("documentos").upload(path, item.file, { contentType: mime, upsert: false, cacheControl: "3600" });
    if (upError) return upError.message.includes("row-level security") ? "Sem permissão para este processo" : "Falha no envio";
    const r = await registerDocumento({ cliente_id: null, processo_id: processoId ?? null, storage_path: path, nome: item.nome, categoria: categoriaDe(item) });
    return r.ok ? null : (r.error ?? "Falha ao registrar");
  }

  async function uploadAll() {
    const queue = items.filter((i) => i.status === "pendente");
    if (!queue.length) return;
    setBusy(true);
    let feitos = 0;
    let ok = 0;
    const porCategoria = new Map<string, number>();
    setProgress({ done: 0, total: queue.length });
    // até 3 envios ao mesmo tempo (pasta com muitos arquivos)
    await emParalelo(queue, 3, async (item) => {
      update(item.key, { status: "enviando", error: undefined });
      const cat = categoriaDe(item);
      const erro = processoId
        ? await enviarDoProcesso(item)
        : await enviarDocumentoCliente({ empresaId, clienteId: clienteId!, file: item.file, nome: item.nome, categoria: cat });
      if (erro) update(item.key, { status: "erro", error: erro });
      else {
        ok++;
        porCategoria.set(cat, (porCategoria.get(cat) ?? 0) + 1);
        update(item.key, { status: "concluido" });
      }
      setProgress({ done: ++feitos, total: queue.length });
    });
    setBusy(false);
    if (ok) {
      const resumo = [...porCategoria.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${n} ${optionLabel(DOC_CATEGORIAS, c)}`).join(", ");
      toast(ok === 1 ? "Documento enviado." : `${ok} documentos enviados e organizados: ${resumo}.`);
      router.refresh();
    }
  }

  const pending = items.filter((i) => i.status === "pendente").length;
  const repetidos = items.filter((i) => i.status === "repetido").length;

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragging(false);
          setLendo(true);
          try {
            const lista = aceitaPasta ? await arquivosArrastados(e.dataTransfer, MAX_FILES * 2) : arquivosDoInput(e.dataTransfer.files);
            if (lista.length) await addFiles(lista);
          } finally {
            setLendo(false);
          }
        }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        aria-label="Selecionar arquivos para envio"
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition",
          dragging ? "border-accent-400 bg-accent-50/60 dark:bg-accent-900/20" : "border-line bg-surface-2/50 hover:border-brand-300 hover:bg-surface-2",
        )}
      >
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200">
          {lendo ? <Loader2 className="h-6 w-6 animate-spin" /> : <CloudUpload className="h-6 w-6" />}
        </div>
        <p className="mt-3 text-sm font-semibold">{lendo ? "Lendo a pasta…" : aceitaPasta ? `Arraste os arquivos ou a pasta ${processoId ? "do processo" : "do cliente"} aqui, ou clique para selecionar` : "Arraste os arquivos aqui ou clique para selecionar"}</p>
        <p className="mt-1 text-xs text-muted">PDF, Word, Excel, imagens (JPG, PNG, HEIC, GIF, TIFF…), TXT ou CSV · um ou vários de uma vez · até 25 MB cada{aceitaPasta ? ` · até ${MAX_FILES} arquivos por vez` : ""}</p>
        {aceitaPasta && (
          <button type="button" onClick={(e) => { e.stopPropagation(); pastaRef.current?.click(); }}
            className="mt-3 inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-1.5 text-sm font-semibold hover:bg-surface-2">
            <FolderUp className="h-4 w-4 text-brand-600" /> Enviar a pasta inteira
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={DOC_ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void addFiles(arquivosDoInput(e.target.files));
            e.target.value = "";
          }}
        />
        {aceitaPasta && (
          <input
            ref={pastaRef}
            type="file"
            multiple
            className="hidden"
            // seleção de pasta (Chrome, Edge, Firefox e Safari)
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.files?.length) void addFiles(arquivosDoInput(e.target.files));
              e.target.value = "";
            }}
          />
        )}
      </div>

      {pastaEstranha && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>A pasta <b>“{pastaEstranha}”</b> não tem o nome nem o CPF de <b>{clienteNome}</b>. Confira se é a pasta certa antes de enviar.</span>
        </p>
      )}
      {aviso && (aviso.pasta || aviso.ignorados > 0 || aviso.limite) && (
        <p className="text-xs text-muted">
          {aviso.pasta && <>Pasta <b className="text-fg">{aviso.pasta}</b>: cada arquivo recebe a categoria pelo nome ou pela subpasta e guarda o caminho da subpasta. </>}
          {aviso.ignorados > 0 && <>{aviso.ignorados} arquivo(s) de sistema ignorado(s). </>}
          {aviso.limite && <b className="text-amber-700 dark:text-amber-300">A pasta tem mais de {MAX_FILES} arquivos: envie o restante depois (os já enviados são pulados).</b>}
        </p>
      )}

      {items.length > 0 && (
        <div className="rounded-2xl border border-line">
          <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="grid h-7 w-7 shrink-0 place-items-center">
                  {i.status === "concluido" ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : i.status === "erro" ? (
                    <AlertTriangle className="h-5 w-5 text-red-600" />
                  ) : i.status === "repetido" ? (
                    <CheckCircle2 className="h-5 w-5 text-slate-400" />
                  ) : i.status === "pendente" ? (
                    <span className="h-2 w-2 rounded-full bg-slate-300" />
                  ) : (
                    <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block break-all font-medium leading-snug", i.status === "repetido" && "text-muted")}>{i.nome}</span>
                  <span className={cn("block text-xs", i.status === "erro" ? "text-red-600" : "text-muted")}>
                    {formatBytes(i.file.size)} · {i.error ?? STATUS_LABEL[i.status]}{!i.error && i.status !== "repetido" && <> · <b className="font-semibold text-fg">{optionLabel(DOC_CATEGORIAS, categoriaDe(i))}</b></>}
                  </span>
                </span>
                {(i.status === "pendente" || i.status === "erro" || i.status === "repetido") && !busy && (
                  <button type="button" onClick={() => setItems((s) => s.filter((x) => x.key !== i.key))} className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label={`Remover ${i.nome}`}>
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {busy && progress.total > 0 && (
            <div className="h-1 overflow-hidden bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label="Progresso do envio">
              <div className="h-full bg-gradient-to-r from-brand-500 to-accent-500 transition-all duration-500" style={{ width: `${Math.max(6, ((progress.done + 0.5) / progress.total) * 100)}%` }} />
            </div>
          )}
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center">
            <label htmlFor="doc-categoria" className="text-xs font-medium text-muted">
              Categoria
            </label>
            <select id="doc-categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} className="input h-9 w-full sm:w-80" disabled={busy}>
              <option value="auto">Automático (pelo nome ou pela pasta)</option>
              {DOC_CATEGORIAS.filter((c) => c.value !== "dossie").map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 sm:ml-auto">
              {busy && <span className="text-xs text-muted tabular-nums">{progress.done}/{progress.total}</span>}
              {!busy && repetidos > 0 && <span className="text-xs text-muted">{repetidos} já no sistema</span>}
              {!busy && items.some((i) => i.status === "concluido" || i.status === "erro" || i.status === "repetido") && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setItems((s) => s.filter((i) => i.status === "pendente"))}>
                  Limpar
                </Button>
              )}
              <Button type="button" variant="accent" size="sm" onClick={uploadAll} loading={busy} disabled={!pending}>
                {busy ? "Enviando…" : `Enviar ${pending || ""} arquivo${pending === 1 ? "" : "s"}`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
