"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, FolderTree, Search, X } from "lucide-react";
import type { Option } from "@/lib/constants";
import { DocumentUploader } from "./document-uploader";

/**
 * Tela Documentos: escolhe o cliente e envia ali mesmo um arquivo, vários de uma vez ou a pasta inteira
 * (PDF, Word, Excel, imagens). Cada arquivo fica vinculado ao cliente escolhido.
 */
export function EnviarDocumentosCliente({ empresaId, options }: { empresaId: string; options: Option[] }) {
  const [filtro, setFiltro] = useState("");
  const [cliente, setCliente] = useState<Option | null>(null);
  const filtrados = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    return (f ? options.filter((o) => o.label.toLowerCase().includes(f)) : options).slice(0, 300);
  }, [filtro, options]);

  if (cliente) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Enviando para</span>
          <b>{cliente.label}</b>
          <button type="button" onClick={() => setCliente(null)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-surface-2 dark:text-brand-300">
            <X className="h-3.5 w-3.5" /> trocar cliente
          </button>
          <Link href={`/clientes/${cliente.value}?tab=documentos`} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
            Abrir a ficha <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {/* key: ao trocar de cliente, a lista de envio recomeça */}
        <DocumentUploader key={cliente.value} empresaId={empresaId} clienteId={cliente.value} clienteNome={cliente.label.split(" · ")[0]} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="relative sm:w-56">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Filtrar clientes…" className="input h-10 pl-9" aria-label="Filtrar clientes" />
      </div>
      <select value="" onChange={(e) => setCliente(options.find((o) => o.value === e.target.value) ?? null)} className="input h-10 sm:w-80" aria-label="Cliente">
        <option value="">{filtrados.length ? "Escolha o cliente para enviar…" : "Nenhum cliente encontrado"}</option>
        {filtrados.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <Link href="/documentos/importar-pastas" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-surface-2">
        <FolderTree className="h-4 w-4 text-brand-600" /> Pastas de vários clientes
      </Link>
    </div>
  );
}
