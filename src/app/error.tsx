"use client";

/**
 * Erro fora das telas internas (inclui o layout do sistema). Aparece, por exemplo, quando o banco ou a API
 * do Supabase não respondem: melhor uma tela clara do que um laço entre /login e /inicio.
 */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center bg-bg p-6">
      <div className="card max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold text-fg">Sistema temporariamente indisponível</h1>
        <p className="mt-2 text-sm text-muted">
          Não foi possível acessar os dados agora. Aguarde alguns minutos e tente de novo.
          {error.digest && <span className="mt-2 block text-xs">Código: {error.digest}</span>}
        </p>
        <button type="button" onClick={reset} className="mt-6 rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">
          Tentar novamente
        </button>
      </div>
    </div>
  );
}
