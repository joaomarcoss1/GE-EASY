import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { CampoApp } from "@/components/campo/campo-app";
import { redirect } from "next/navigation";
import { podeUsarCampo } from "@/lib/campo/acesso";

export const dynamic = "force-dynamic";

/**
 * App de campo do consultor. A página não traz dados pessoais (o service worker guarda esta tela para o
 * modo offline); os dados vêm à parte e ficam criptografados no aparelho.
 */
export default async function CampoPage() {
  const session = await requireSession();
  // só quem executa rotas, cadastra, lança despesas ou bate ponto
  if (!podeUsarCampo(session.profile)) redirect("/inicio?erro=permissao");
  const supabase = await createClient();
  const { data: app } = await supabase.from("configuracoes").select("valor").eq("chave", "app").maybeSingle();
  return (
    <Suspense>
      <CampoApp
        inicial={null}
        usuarioId={session.userId}
        empresaId={session.empresa!.id}
        vapidKey={env.vapidPublicKey}
        versaoMinima={(app?.valor as { versao_minima?: string } | null)?.versao_minima ?? null}
      />
    </Suspense>
  );
}
