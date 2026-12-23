"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleAlert, Clock, CopyCheck, RotateCcw, Trash2, UserRoundCog } from "lucide-react";
import { descartarRetido, historico, pendentes, reenviarRetido, retidos, type Historico, type ItemFila } from "@/lib/campo/fila";
import { TENTATIVAS_ATENCAO } from "@/lib/campo/agenda-fila";
import { useCampo } from "./contexto";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** O que está esperando envio, o que o sistema recusou (guardado para decidir) e o resultado dos últimos envios. */
export function TelaFila() {
  const { snap, fila, sincronizar, sincronizando, online, aviso } = useCampo();
  const [itens, setItens] = useState<ItemFila[]>([]);
  const [ret, setRet] = useState<ItemFila[]>([]);
  const [hist, setHist] = useState<Historico[]>([]);
  const [trocando, setTrocando] = useState<string | null>(null);
  const [novoCliente, setNovoCliente] = useState("");
  useEffect(() => {
    const ler = () => { pendentes().then(setItens); retidos().then(setRet); historico().then(setHist); };
    ler();
    window.addEventListener("campo:fila", ler);
    return () => window.removeEventListener("campo:fila", ler);
  }, [fila]);

  const tentar = async (id: string, cliente?: string) => {
    await reenviarRetido(id, cliente);
    setTrocando(null);
    setNovoCliente("");
    aviso("Registro de volta na fila de envio.");
    if (online) void sincronizar(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Envios</h1>
        <button type="button" disabled={sincronizando || !online} onClick={() => sincronizar(true)} className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{sincronizando ? "Enviando…" : "Enviar agora"}</button>
      </div>

      {ret.length > 0 && (
        <section className="card border-2 border-amber-300">
          <p className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4" /> Recusados pelo sistema ({ret.length}) — guardados no aparelho</p>
          <ul className="divide-y divide-line">
            {ret.map((i) => {
              const doc = i.tipo === "documento" || i.tipo === "marcar_enviado";
              return (
                <li key={i.id} className="space-y-2 px-4 py-3 text-sm">
                  <span className="block font-medium">{i.resumo}</span>
                  <span className="block text-xs text-amber-800 dark:text-amber-200">{i.motivo}</span>
                  <span className="block text-[11px] text-muted">Feito em {quando(i.criado_em)}{i.retido_em ? ` · recusado em ${quando(i.retido_em)}` : ""}</span>
                  {trocando === i.id ? (
                    <div className="space-y-2">
                      <select className="input" value={novoCliente} onChange={(e) => setNovoCliente(e.target.value)} aria-label="Cliente certo">
                        <option value="">Escolha o cliente certo…</option>
                        {snap.carteira.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.documento ? ` · ${c.documento}` : ""}</option>)}
                      </select>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setTrocando(null)} className="flex-1 rounded-xl border border-line py-2 text-xs font-semibold">Cancelar</button>
                        <button type="button" disabled={!novoCliente} onClick={() => tentar(i.id, novoCliente)} className="flex-1 rounded-xl bg-brand-700 py-2 text-xs font-semibold text-white disabled:opacity-50">Enviar para este cliente</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => tentar(i.id)} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold"><RotateCcw className="h-3.5 w-3.5" /> Tentar de novo</button>
                      {doc && <button type="button" onClick={() => { setTrocando(i.id); setNovoCliente(""); }} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold"><UserRoundCog className="h-3.5 w-3.5" /> Trocar cliente</button>}
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Descartar "${i.resumo}"? O registro${i.arquivos.length ? " e o arquivo" : ""} serão apagados do aparelho e isso não pode ser desfeito.`)) return;
                          await descartarRetido(i.id);
                          aviso("Registro descartado.");
                        }}
                        className="flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Descartar
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card">
        <p className="border-b border-line px-4 py-3 text-sm font-semibold">Aguardando envio ({itens.length})</p>
        {itens.length === 0 ? <p className="px-4 py-3 text-sm text-muted">Tudo enviado.</p> : (
          <ul className="divide-y divide-line">
            {itens.map((i) => (
              <li key={i.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                {i.tentativas >= TENTATIVAS_ATENCAO ? <AlertTriangle className="mt-0.5 h-4 w-4 text-red-600" /> : <Clock className="mt-0.5 h-4 w-4 text-amber-600" />}
                <span className="min-w-0 flex-1">
                  <span className="block">{i.resumo}</span>
                  <span className="block text-[11px] text-muted">Feito em {quando(i.criado_em)}</span>
                  {i.erro && <span className="block text-xs text-muted">{i.erro} · {i.tentativas} tentativa(s){i.proxima_em ? ` · próxima ${quando(i.proxima_em)}` : ""}</span>}
                  {i.tentativas >= TENTATIVAS_ATENCAO && <span className="block text-xs font-semibold text-red-700">Precisa de atenção: avise o suporte se continuar. O registro segue guardado.</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <p className="border-b border-line px-4 py-3 text-sm font-semibold">Últimos envios</p>
        {hist.length === 0 ? <p className="px-4 py-3 text-sm text-muted">Nenhum envio ainda.</p> : (
          <ul className="divide-y divide-line">
            {hist.map((h) => (
              <li key={h.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                {h.status === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /> : h.status === "duplicado" ? <CopyCheck className="mt-0.5 h-4 w-4 text-sky-600" /> : <CircleAlert className="mt-0.5 h-4 w-4 text-red-600" />}
                <span className="min-w-0 flex-1"><span className="block">{h.resumo}</span><span className="block text-xs text-muted">{h.mensagem} · {new Date(h.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
