"use client";
import { useMemo, useState } from "react";
import { ArrowLeft, Camera, FileWarning, MessageCircle, Phone, Search, UserPlus } from "lucide-react";
import { CASO_STATUS, SETORES_PROCESSO } from "@/lib/constants";
import { useCampo } from "./contexto";

const rotuloStatus = (s: string) => CASO_STATUS.find((x) => x.value === s)?.label ?? s;
const rotuloSetor = (s: string | null) => SETORES_PROCESSO.find((x) => x.value === s)?.label ?? null;
const dataBR = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");

/**
 * Carteira do assessor/consultor no app (funciona sem internet): busca, e a ficha resumida de cada cliente com
 * os processos (status, setor e o último recado de encaminhamento) e os documentos que ainda faltam.
 */
export function TelaClientes() {
  const { snap, params, irPara } = useCampo();
  const [busca, setBusca] = useState("");
  const [abertoId, setAbertoId] = useState<string | null>(params.cliente ?? null);
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const todos = snap.carteira;
    if (!q) return todos.slice(0, 80);
    return todos.filter((c) => `${c.nome} ${c.cidade ?? ""} ${c.documento ?? ""}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q)).slice(0, 80);
  }, [busca, snap.carteira]);
  const aberto = snap.carteira.find((c) => c.id === abertoId);

  if (aberto) {
    const tel = (aberto.telefone ?? "").replace(/\D/g, "");
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => setAbertoId(null)} className="flex items-center gap-1.5 text-sm font-semibold text-brand-700 dark:text-brand-200"><ArrowLeft className="h-4 w-4" /> Clientes</button>
        <div className="card p-4">
          <p className="text-lg font-bold">{aberto.nome}</p>
          <p className="text-sm text-muted">{[aberto.cidade, aberto.documento].filter(Boolean).join(" · ") || "—"}</p>
          {tel.length >= 10 && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={`tel:${tel}`} className="flex items-center justify-center gap-1.5 rounded-xl border border-line py-2.5 text-sm font-semibold"><Phone className="h-4 w-4" /> Ligar</a>
              <a href={`https://wa.me/55${tel}`} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl border border-line py-2.5 text-sm font-semibold"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
            </div>
          )}
        </div>

        <section className="card">
          <p className="border-b border-line px-4 py-3 text-sm font-semibold">Processos</p>
          {(aberto.casos ?? []).length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">Nenhum processo visível para você (processos em análise, pendência ou exigência ficam com o administrativo).</p>
          ) : (
            <ul className="divide-y divide-line">
              {(aberto.casos ?? []).map((k) => (
                <li key={k.id} className="px-4 py-3 text-sm">
                  <p className="font-semibold">{k.tipo}</p>
                  <p className="text-xs text-muted">
                    <b className="text-fg">{rotuloStatus(k.status)}</b>
                    {rotuloSetor(k.setor) ? ` · setor ${rotuloSetor(k.setor)}` : ""}
                    {k.recebido_em ? ` · entrada ${dataBR(k.recebido_em)}` : ""}
                  </p>
                  {k.encaminhamento_obs && <p className="mt-1 rounded-lg bg-surface-2 px-2 py-1.5 text-xs">“{k.encaminhamento_obs}”{k.encaminhado_em ? <span className="text-muted"> · {dataBR(k.encaminhado_em)}</span> : null}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <p className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold"><FileWarning className="h-4 w-4" /> Documentos que faltam</p>
          {(aberto.faltando ?? []).length === 0 ? (
            <p className="px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">Nenhum documento obrigatório faltando.</p>
          ) : (
            <ul className="space-y-1 px-4 py-3 text-sm">{(aberto.faltando ?? []).map((d) => <li key={d}>• {d}</li>)}</ul>
          )}
          {snap.pode.cadastrar && (
            <div className="border-t border-line p-3">
              <button type="button" onClick={() => irPara("scanner", { cliente: aberto.id, nome: aberto.nome })} className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 py-3 font-semibold text-white">
                <Camera className="h-5 w-5" /> Enviar ou marcar documentos
              </button>
            </div>
          )}
        </section>
        <p className="text-center text-[11px] text-muted">Dados de {new Date(snap.gerado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Sincronize para atualizar.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Clientes <span className="text-sm font-normal text-muted">({snap.carteira.length})</span></h1>
        {snap.pode.cadastrar && (
          <button type="button" onClick={() => irPara("cadastro")} className="flex items-center gap-1.5 rounded-xl bg-brand-700 px-3 py-2 text-xs font-semibold text-white"><UserPlus className="h-4 w-4" /> Novo</button>
        )}
      </div>
      <label className="relative block">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input className="input pl-9" placeholder="Buscar por nome, cidade ou final do CPF" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </label>
      {lista.length === 0 ? (
        <p className="card px-4 py-6 text-center text-sm text-muted">{snap.carteira.length ? "Nenhum cliente encontrado." : "Nenhum cliente na sua carteira ainda."}</p>
      ) : (
        <ul className="card divide-y divide-line">
          {lista.map((c) => {
            const k = c.casos?.[0];
            return (
              <li key={c.id}>
                <button type="button" onClick={() => setAbertoId(c.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.nome}</span>
                    <span className="block truncate text-xs text-muted">{[c.cidade, k ? `${k.tipo}: ${rotuloStatus(k.status)}` : null].filter(Boolean).join(" · ") || "—"}</span>
                  </span>
                  {(c.faltando ?? []).length > 0 && <span className="shrink-0 rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">falta {(c.faltando ?? []).length}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!busca && snap.carteira.length > 80 && <p className="text-center text-xs text-muted">Mostrando 80 de {snap.carteira.length}. Use a busca para achar os outros.</p>}
    </div>
  );
}
