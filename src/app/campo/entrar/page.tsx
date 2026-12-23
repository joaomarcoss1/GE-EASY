import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ShieldCheck, WifiOff } from "lucide-react";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { InstalarApp } from "./instalar-app";

export const metadata: Metadata = { title: "Entrar · EASY Campo" };

/**
 * Entrada do app de campo (rota própria, pública): login pensado para o celular, que leva direto ao app,
 * e as instruções para instalar na tela inicial. Endereço curto: /app.
 */
export default async function EntrarCampoPage({ searchParams }: { searchParams: Promise<{ next?: string; motivo?: string }> }) {
  const sp = await searchParams;
  const next = sp.next && sp.next.startsWith("/campo") && !sp.next.startsWith("//") ? sp.next : "/campo";
  return (
    <div className="flex min-h-screen flex-col bg-brand-900 text-white">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-8 pt-[max(2.5rem,env(safe-area-inset-top))]">
        <div className="mb-6 flex flex-col items-center text-center">
          <Image src="/brand/logo-circle.png" alt="EASY" width={88} height={88} priority className="h-20 w-20 rounded-full shadow-lg" />
          <h1 className="mt-4 text-2xl font-bold tracking-tight">EASY Campo</h1>
          <p className="mt-1 text-sm text-white/75">App do assessor: clientes, cadastro, documentos, rota e ponto — funciona sem internet.</p>
        </div>

        <div className="rounded-3xl bg-surface p-6 text-fg shadow-2xl">
          {sp.motivo === "inatividade" && <p className="mb-4 rounded-xl bg-sky-50 px-3.5 py-2.5 text-sm text-sky-800">Sua sessão foi encerrada por inatividade. Entre novamente.</p>}
          {sp.motivo === "revogado" && <p className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">O acesso deste aparelho foi encerrado pela gestão e os dados locais foram apagados. Entre novamente.</p>}
          {sp.motivo === "pin" && <p className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">PIN errado 5 vezes: os dados do aparelho foram apagados e a sessão foi encerrada. Os registros ainda não enviados continuam guardados: entre com a senha e digite o PIN certo para enviá-los.</p>}
          <LoginForm next={next} rotulo="Entrar no app de campo" />
        </div>

        <InstalarApp />

        <div className="mt-auto space-y-2 pt-8 text-center text-xs text-white/70">
          <p className="flex items-center justify-center gap-1.5"><WifiOff className="h-3.5 w-3.5" /> Depois de entrar uma vez com internet, o app abre mesmo sem sinal.</p>
          <p className="flex items-center justify-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5" /> Dados criptografados no aparelho · acesso só para a equipe autorizada</p>
          <p><Link href="/login" className="underline hover:text-white">Entrar no sistema completo (computador)</Link></p>
        </div>
      </div>
    </div>
  );
}
