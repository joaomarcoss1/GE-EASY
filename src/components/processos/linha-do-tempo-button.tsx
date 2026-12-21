import { History } from "lucide-react";

/** Baixa o PDF "Linha do tempo do processo" (todas as datas do processo, com logo, cliente e processo). */
export function LinhaDoTempoButton({ casoId, compacto }: { casoId: string; compacto?: boolean }) {
  return (
    <a
      href={`/api/casos/${casoId}/linha-do-tempo`}
      title="Baixar a linha do tempo do processo (PDF)"
      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold hover:bg-surface-2"
    >
      <History className="h-3.5 w-3.5 text-brand-600" /> {compacto ? "Linha do tempo" : "Linha do tempo (PDF)"}
    </a>
  );
}
