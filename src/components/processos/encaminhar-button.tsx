"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Send } from "lucide-react";
import { Modal } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { encaminharCaso } from "@/lib/actions/comercial";
import { CASO_STATUS, SETORES_PROCESSO } from "@/lib/constants";
import type { ActionState } from "@/lib/actions/types";
import { cn } from "@/lib/cn";

export type PessoasPorSetor = Partial<Record<(typeof SETORES_PROCESSO)[number]["value"], { id: string; nome: string }[]>>;

const COR: Record<string, string> = {
  analise: "border-sky-500 bg-sky-50 dark:bg-sky-950/40",
  pendencias: "border-amber-500 bg-amber-50 dark:bg-amber-950/40",
  exigencias: "border-red-500 bg-red-50 dark:bg-red-950/40",
  comercial: "border-accent-500 bg-accent-50 dark:bg-accent-950/40",
  ajuizamento: "border-violet-500 bg-violet-50 dark:bg-violet-950/40",
  arquivo: "border-slate-400 bg-slate-50 dark:bg-slate-900/40",
};
const rotulo = (s: string) => CASO_STATUS.find((x) => x.value === s)?.label ?? s;

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-800 disabled:opacity-60">
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Encaminhar
    </button>
  );
}

/**
 * Encaminha o processo entre setores: escolhe o setor, o status que o processo leva, a pessoa (opcional)
 * e o que precisa ser feito. Cada envio fica no histórico do processo e avisa quem recebe.
 */
export function EncaminharButton({ casoId, cliente, tipo, status, setor, pessoas, protocolo, situacao, compacto }: {
  casoId: string;
  cliente: string;
  tipo: string;
  status: string;
  setor: string | null;
  pessoas: PessoasPorSetor;
  protocolo?: string | null;
  situacao?: string | null;
  compacto?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [destino, setDestino] = useState<string>(setor && setor !== "analise" ? "analise" : "pendencias");
  const opcoes = SETORES_PROCESSO.find((s) => s.value === destino)!;
  const [novoStatus, setNovoStatus] = useState(opcoes.status[0]);
  // campos controlados: depois de um erro o React limpa o formulário, e o texto digitado não pode se perder
  const [para, setPara] = useState("");
  const [obs, setObs] = useState("");
  const [prot, setProt] = useState(protocolo ?? "");
  const [sit, setSit] = useState(situacao ?? "");
  const [state, action] = useActionState<ActionState, FormData>(encaminharCaso, {});
  const ultimo = useRef<ActionState | null>(null);
  const toast = useToast();
  const router = useRouter();

  useEffect(() => {
    if (state === ultimo.current) return;
    ultimo.current = state;
    if (state.ok) {
      toast(state.message ?? "Processo encaminhado.");
      setAberto(false);
      setObs("");
      setPara("");
      router.refresh();
    } else if (state.error && !state.fieldErrors) toast(state.error, "error");
  }, [state, toast, router]);

  const escolherSetor = (v: string) => {
    setDestino(v);
    setPara("");
    setNovoStatus(SETORES_PROCESSO.find((s) => s.value === v)!.status[0]);
  };
  const lista = pessoas[destino as keyof PessoasPorSetor] ?? [];
  const setorAtual = SETORES_PROCESSO.find((s) => s.value === setor);

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        title="Encaminhar o processo para outro setor"
        className={cn("inline-flex items-center gap-1.5 rounded-lg bg-brand-700 font-semibold text-white transition hover:bg-brand-800", compacto ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm")}
      >
        <Send className="h-3.5 w-3.5" /> Encaminhar
      </button>
      <Modal open={aberto} onClose={() => setAberto(false)} title={`Encaminhar — ${cliente}`} className="max-w-2xl">
        <form action={action} noValidate className="space-y-4">
          <input type="hidden" name="caso_id" value={casoId} />
          <input type="hidden" name="setor" value={destino} />
          <p className="text-sm text-muted">
            {tipo} · hoje em <b className="text-fg">{setorAtual?.label ?? "—"}</b> com o status <b className="text-fg">{rotulo(status)}</b>.
          </p>
          {state.error && state.fieldErrors && (
            <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"><AlertCircle className="h-4 w-4 shrink-0" />{state.error}</p>
          )}

          <fieldset>
            <legend className="label">1. Para qual setor?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup">
              {SETORES_PROCESSO.map((s) => (
                <button key={s.value} type="button" role="radio" aria-checked={destino === s.value} onClick={() => escolherSetor(s.value)} title={s.descricao}
                  className={cn("min-w-0 rounded-xl border-2 px-2.5 py-2 text-left transition", destino === s.value ? COR[s.value] : "border-line hover:bg-surface-2")}>
                  <span className="block text-sm font-bold leading-tight">{s.label}</span>
                  {setor === s.value && <span className="block text-[10.5px] font-semibold text-muted">setor atual</span>}
                  <span className="mt-0.5 hidden text-[11px] leading-snug text-muted sm:block">{s.descricao}</span>
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted sm:hidden">{opcoes.descricao}</p>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="label">2. Com qual status?</span>
              <select name="status" value={novoStatus} onChange={(e) => setNovoStatus(e.target.value)} className="input">
                {opcoes.status.map((s) => <option key={s} value={s}>{rotulo(s)}</option>)}
              </select>
              {state.fieldErrors?.status && <span className="mt-1 block text-xs text-red-600">{state.fieldErrors.status}</span>}
            </label>
            <label className="block text-sm">
              <span className="label">3. Para quem? <span className="font-normal text-muted">(opcional)</span></span>
              <select name="destinatario_id" value={para} onChange={(e) => setPara(e.target.value)} className="input">
                <option value="">Todo o setor</option>
                {lista.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </label>
          </div>

          {novoStatus === "habilitado" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm"><span className="label">Protocolo do INSS *</span><input name="protocolo_inss" value={prot} onChange={(e) => setProt(e.target.value)} maxLength={40} className="input" />{state.fieldErrors?.protocolo_inss && <span className="mt-1 block text-xs text-red-600">{state.fieldErrors.protocolo_inss}</span>}</label>
              <label className="block text-sm"><span className="label">Estado atual *</span><input name="situacao_atual" value={sit} onChange={(e) => setSit(e.target.value)} maxLength={300} className="input" />{state.fieldErrors?.situacao_atual && <span className="mt-1 block text-xs text-red-600">{state.fieldErrors.situacao_atual}</span>}</label>
            </div>
          )}

          <label className="block text-sm">
            <span className="label">4. O que precisa ser feito? *</span>
            <textarea name="observacao" value={obs} onChange={(e) => setObs(e.target.value)} rows={3} maxLength={1000} className="input resize-y"
              placeholder={destino === "pendencias" ? "Ex.: falta a procuração assinada e o comprovante de residência atualizado." : destino === "exigencias" ? "Ex.: INSS pediu certidão de nascimento autenticada até 05/12." : "Ex.: documentos conferidos, pode protocolar."} />
            {state.fieldErrors?.observacao && <span className="mt-1 block text-xs text-red-600">{state.fieldErrors.observacao}</span>}
          </label>

          <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted">Quem recebe é avisado no sino e vê o processo em “Encaminhados para mim”.</p>
            <Enviar />
          </div>
        </form>
      </Modal>
    </>
  );
}
