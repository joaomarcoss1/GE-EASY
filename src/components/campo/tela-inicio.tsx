"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, AlarmClock, Camera, Clock, Map as MapIcon, Receipt, UserPlus, Users, ClipboardList } from "lucide-react";
import { useCampo } from "./contexto";
import { pendentes } from "@/lib/campo/fila";
import { hojeISO } from "./tipos";

const diasAte = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400_000);

/** Painel do consultor: rota do dia, prazos dos 45 dias, leads, despesas e atalhos. */
export function TelaInicio() {
  const { snap, irPara, fila } = useCampo();
  const hoje = hojeISO();
  // registro feito há mais de 24 h e ainda não enviado: o corretor precisa abrir com internet
  const [maisAntigo, setMaisAntigo] = useState<string | null>(null);
  useEffect(() => { pendentes().then((p) => setMaisAntigo(p[0]?.criado_em ?? null)).catch(() => undefined); }, [fila]);
  const atrasado = maisAntigo && Date.now() - new Date(maisAntigo).getTime() > 24 * 3600_000;
  const rotaAtiva = snap.rotas.find((r) => r.status === "em_andamento") ?? snap.rotas.find((r) => r.data === hoje && r.status === "planejada");
  const feitas = rotaAtiva ? rotaAtiva.paradas.filter((p) => p.status === "visitada").length : 0;
  const atalhos = [
    snap.pode.cadastrar && { t: "cadastro" as const, label: "Cadastro", icon: <UserPlus className="h-6 w-6" /> },
    snap.pode.cadastrar && { t: "scanner" as const, label: "Scanner", icon: <Camera className="h-6 w-6" /> },
    snap.pode.despesas && { t: "despesa" as const, label: "Despesa", icon: <Receipt className="h-6 w-6" /> },
    snap.pode.ponto && { t: "ponto" as const, label: "Ponto", icon: <Clock className="h-6 w-6" /> },
  ].filter(Boolean) as { t: "cadastro" | "scanner" | "despesa" | "ponto"; label: string; icon: React.ReactNode }[];
  const comFalta = snap.carteira.filter((c) => (c.faltando ?? []).length > 0).length;

  return (
    <div className="space-y-4">
      {atrasado && (
        <button type="button" onClick={() => irPara("fila")} className="flex w-full items-start gap-2 rounded-xl bg-red-50 p-3 text-left text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span><b className="block">Há registros feitos há mais de 1 dia sem enviar</b>Conecte à internet (Wi-Fi ou dados) com o app aberto até o contador chegar a zero.</span>
        </button>
      )}
      {snap.pode.rotas && (
        <button type="button" onClick={() => irPara("rota", rotaAtiva ? { rota: rotaAtiva.id } : {})} className="card w-full p-4 text-left">
          <div className="flex items-center gap-2 text-sm font-semibold text-muted"><MapIcon className="h-4 w-4" /> Rota do dia</div>
          {rotaAtiva ? (
            <>
              <p className="mt-1 text-lg font-bold">{rotaAtiva.nome}</p>
              <p className="text-sm text-muted">{rotaAtiva.status === "em_andamento" ? "Em andamento" : "Não iniciada"} · {feitas}/{rotaAtiva.paradas.length} parada(s)</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-emerald-500" style={{ width: `${rotaAtiva.paradas.length ? (feitas / rotaAtiva.paradas.length) * 100 : 0}%` }} /></div>
            </>
          ) : <p className="mt-1 text-sm text-muted">Nenhuma rota para hoje.</p>}
        </button>
      )}

      {atalhos.length > 0 && (
        <div className="grid grid-cols-4 gap-2">
          {atalhos.map((a) => (
            <button key={a.t} type="button" onClick={() => irPara(a.t)} className="card flex flex-col items-center gap-1.5 px-1 py-3 text-xs font-semibold">
              <span className="text-brand-700 dark:text-brand-200">{a.icon}</span>
              {a.label}
            </button>
          ))}
        </div>
      )}

      <button type="button" onClick={() => irPara("clientes")} className="card flex w-full items-center gap-3 p-4 text-left">
        <Users className="h-6 w-6 shrink-0 text-brand-700 dark:text-brand-200" />
        <span className="min-w-0 flex-1"><b className="block">Meus clientes ({snap.carteira.length})</b><span className="text-xs text-muted">{comFalta ? `${comFalta} com documento faltando` : "Processos e documentos de cada cliente"} · funciona sem internet</span></span>
      </button>

      <a href="/comercial/meu-resumo" className="card flex items-center gap-3 border-2 border-brand-200 p-4 dark:border-brand-800">
        <ClipboardList className="h-6 w-6 shrink-0 text-brand-700 dark:text-brand-200" />
        <span className="min-w-0 flex-1"><b className="block">Resumo do dia</b><span className="text-xs text-muted">Processos, ligações e para quem ligou · menos de 2 min (precisa de internet)</span></span>
      </a>

      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4"><p className="text-xs text-muted">Leads novos</p><p className="text-2xl font-bold">{snap.contadores.leads_novos}</p></div>
        <div className="card p-4"><p className="text-xs text-muted">Despesas em análise</p><p className="text-2xl font-bold">{snap.contadores.despesas_pendentes}</p></div>
      </div>

      <section className="card">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold"><AlarmClock className="h-4 w-4" /> Documentação pendente</div>
        {snap.pendencias.length === 0 ? <p className="px-4 py-4 text-sm text-muted">Nenhum cliente com documentação pendente.</p> : (
          <ul className="divide-y divide-line">
            {snap.pendencias.map((c) => {
              const d = c.prazo_documentacao ? diasAte(c.prazo_documentacao) : null;
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => irPara("scanner", { cliente: c.id })} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                    <span className={`mt-0.5 rounded-lg px-2 py-1 text-xs font-bold ${d != null && d <= 3 ? "bg-red-100 text-red-700" : d != null && d <= 7 ? "bg-amber-100 text-amber-800" : "bg-surface-2"}`}>{d != null ? (d > 0 ? `${d}d` : "hoje") : "—"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.nome}</span>
                      <span className="block truncate text-xs text-muted">{c.faltando?.length ? `Falta: ${c.faltando.join(", ")}` : c.cidade ?? ""}</span>
                    </span>
                    <Camera className="h-4 w-4 text-muted" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="flex items-center gap-1.5 border-t border-line px-4 py-2 text-[11px] text-muted"><Users className="h-3.5 w-3.5" /> Ao fim do prazo o cliente vai para a base administrativa.</p>
      </section>
      <p className="text-center text-[11px] text-muted">Dados de {new Date(snap.gerado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
    </div>
  );
}
