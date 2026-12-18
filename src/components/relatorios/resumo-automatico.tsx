import { comDeclarados, indicadoresComValor, textoComplemento, dataBR, type ComplementoDia, type Contagem } from "@/lib/relatorio-trabalho/formato";

/**
 * Resumo automático do trabalho de uma pessoa: números por tipo (o que o sistema captou) e, abaixo, o que ela
 * completou no resumo do dia (ligações e trabalho fora do sistema).
 */
export function ResumoAutomatico({ contagem, extras, clientes, vazio = "Nada registrado no sistema ainda." }: { contagem: Contagem; extras: ComplementoDia[]; clientes: number; vazio?: string }) {
  const ind = indicadoresComValor(comDeclarados(contagem, extras));
  const completados = extras.filter((e) => textoComplemento(e) !== dataBR(e.data));
  return (
    <div className="space-y-3 p-4">
      {ind.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <Numero rotulo="Clientes trabalhados" valor={clientes} destaque />
          {ind.map((i) => <Numero key={i.k} rotulo={i.rotulo} valor={i.valor} />)}
        </div>
      ) : (
        <p className="text-sm text-muted">{vazio}</p>
      )}
      {completados.length > 0 && (
        <div className="rounded-xl border border-dashed border-line bg-surface-2/50 p-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Completado no resumo do dia (fora do sistema)</p>
          <ul className="space-y-1 text-sm">
            {completados.map((e) => <li key={e.data} className="leading-relaxed">{textoComplemento(e)}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function Numero({ rotulo, valor, destaque }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <div className={destaque ? "rounded-xl bg-brand-700 px-3 py-2 text-white" : "rounded-xl border border-line bg-surface px-3 py-2"}>
      <p className="text-xl font-bold tabular-nums">{valor}</p>
      <p className={destaque ? "text-xs text-white/80" : "text-xs text-muted"}>{rotulo}</p>
    </div>
  );
}
