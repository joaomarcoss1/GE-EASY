import { ArrowRight, Send } from "lucide-react";
import { CASO_STATUS, SETORES_PROCESSO } from "@/lib/constants";
import { dateTime } from "@/lib/format";
import { EditarEncaminhamentoButton } from "./editar-encaminhamento-button";

export interface Encaminhamento {
  id: string;
  caso_id: string;
  de_setor: string | null;
  para_setor: string;
  de_status: string | null;
  para_status: string;
  destinatario_id: string | null;
  observacao: string | null;
  por: string | null;
  em: string;
  editado_em?: string | null;
}

const setor = (v: string | null) => SETORES_PROCESSO.find((s) => s.value === v)?.label ?? "—";
const status = (v: string | null) => CASO_STATUS.find((s) => s.value === v)?.label ?? "—";

/** Último encaminhamento do processo em destaque e, abrindo, todo o caminho entre os setores. */
export function HistoricoEncaminhamentos({ itens, nomes, meuId }: { itens: Encaminhamento[]; nomes: Record<string, string>; meuId?: string }) {
  if (!itens.length) return null;
  const [ultimo, ...anteriores] = itens;
  const linha = (e: Encaminhamento) => (
    <>
      <span className="flex flex-wrap items-center gap-1">
        <b>{setor(e.de_setor)}</b> <ArrowRight className="h-3 w-3" /> <b>{setor(e.para_setor)}</b> · {status(e.para_status)}
        {e.destinatario_id && <> · para {nomes[e.destinatario_id] ?? "—"}</>}
      </span>
      <span className="block text-muted">{e.por ? `por ${nomes[e.por] ?? "—"} · ` : ""}{dateTime(e.em)}</span>
      {(e.observacao || (meuId && e.por === meuId)) && (
        <span className="mt-0.5 flex items-start gap-1">
          <span className="whitespace-pre-line">{e.observacao ? `“${e.observacao}”` : <span className="text-muted">sem texto</span>}{e.editado_em && <span className="text-muted"> (editado)</span>}</span>
          {meuId && e.por === meuId && <EditarEncaminhamentoButton encaminhamentoId={e.id} texto={e.observacao} />}
        </span>
      )}
    </>
  );
  return (
    <div className="mt-2 max-w-md rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-xs">
      <p className="mb-1 flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-300"><Send className="h-3 w-3" /> Último encaminhamento</p>
      {linha(ultimo)}
      {anteriores.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer font-semibold text-brand-600 dark:text-brand-300">Caminho completo ({itens.length} envios)</summary>
          <ol className="mt-1.5 space-y-2 border-l-2 border-line pl-2.5">
            {anteriores.map((e) => <li key={e.id}>{linha(e)}</li>)}
          </ol>
        </details>
      )}
    </div>
  );
}
