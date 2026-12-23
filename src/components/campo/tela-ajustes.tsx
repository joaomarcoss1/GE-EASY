"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, HardDrive, KeyRound, LogOut, Trash2 } from "lucide-react";
import { apagarTudo, definirPin, idDoAparelho, pedirArmazenamentoPersistente, pendentesDoAparelho, PIN_MINIMO, pinAntigo, removerPin, situacaoArmazenamento, temPin } from "@/lib/campo/local";
import { salvarPushAssinatura } from "@/lib/actions/campo";
import { signOutCampo } from "@/lib/actions/auth";
import { useCampo } from "./contexto";

const b64ParaBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** PIN de bloqueio, notificações push, apagar os dados do aparelho e sair. */
export function TelaAjustes({ vapidKey }: { vapidKey: string }) {
  const { aviso, params } = useCampo();
  const router = useRouter();
  const [comPin, setComPin] = useState(false);
  const [pin, setPin] = useState("");
  const [push, setPush] = useState<"ativo" | "inativo" | "indisponivel">("inativo");
  const [antigo, setAntigo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [armaz, setArmaz] = useState<{ persistente: boolean; usadoMb: number | null; livreMb: number | null } | null>(null);
  useEffect(() => {
    temPin().then(setComPin);
    pinAntigo().then(setAntigo);
    situacaoArmazenamento().then(setArmaz);
    if (!("PushManager" in window) || !vapidKey) setPush("indisponivel");
    else navigator.serviceWorker?.ready.then((r) => r.pushManager.getSubscription()).then((s) => setPush(s ? "ativo" : "inativo")).catch(() => undefined);
  }, [vapidKey]);

  const ativarPush = async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") return aviso("Permita as notificações nas configurações do navegador.", "erro");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ParaBytes(vapidKey) as BufferSource });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const r = await salvarPushAssinatura({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo_id: await idDoAparelho() });
      if (!r.ok) return aviso(r.error ?? "Falha ao ativar.", "erro");
      setPush("ativo");
      aviso("Notificações ativadas.");
    } catch {
      aviso("Este navegador não permitiu as notificações. No iPhone, instale o app na tela inicial primeiro.", "erro");
    }
  };

  // ao sair, os dados locais são sempre apagados (aparelho pode ser compartilhado)
  const sair = async () => {
    const pend = await pendentesDoAparelho();
    if (pend && !confirm(`Há ${pend} registro(s) ainda não enviados. Se sair agora eles serão perdidos. Continuar?`)) return;
    await apagarTudo();
    await signOutCampo();
    router.replace("/campo/entrar");
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Ajustes</h1>
      <section className="card space-y-3 p-4">
        <p className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" /> PIN de bloqueio</p>
        <p className="text-sm text-muted">Com PIN, os dados guardados no aparelho só abrem com ele. O app pede o PIN ao abrir e após 5 minutos fora. Cinco erros apagam os dados pessoais do aparelho (os envios pendentes ficam guardados).</p>
        {(antigo || params.novo_pin) && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Crie um PIN novo de {PIN_MINIMO} números: o PIN antigo não protegia os dados guardados.</p>}
        <input className="input" type="password" inputMode="numeric" maxLength={10} placeholder={comPin ? `Novo PIN (${PIN_MINIMO} a 10 números)` : `Criar PIN (${PIN_MINIMO} a 10 números)`} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        <div className="flex gap-2">
          <button type="button" disabled={pin.length < PIN_MINIMO || ocupado} onClick={async () => {
            setOcupado(true);
            try { await definirPin(pin); setPin(""); setComPin(true); setAntigo(false); aviso("PIN definido. Os dados do aparelho agora só abrem com ele."); }
            catch (e) { aviso(e instanceof Error ? e.message : "Não foi possível definir o PIN.", "erro"); }
            finally { setOcupado(false); }
          }} className="flex-1 rounded-xl bg-brand-700 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Salvar PIN</button>
          {comPin && <button type="button" disabled={ocupado} onClick={async () => {
            if (!window.confirm("Remover o PIN? Os dados do aparelho deixam de depender dele.")) return;
            setOcupado(true);
            try { await removerPin(); setComPin(false); setAntigo(false); aviso("PIN removido."); }
            catch { aviso("Não foi possível remover o PIN.", "erro"); }
            finally { setOcupado(false); }
          }} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-semibold">Remover</button>}
        </div>
      </section>
      <section className="card space-y-2 p-4">
        <p className="flex items-center gap-2 font-semibold"><Bell className="h-4 w-4" /> Notificações</p>
        <p className="text-sm text-muted">Lead novo, prazo dos 45 dias, rota alterada, mensagem na fila e aprovação de despesas.</p>
        {push === "indisponivel" ? <p className="text-sm text-muted">Indisponível neste navegador ou não configurado pela empresa.</p> : push === "ativo" ? <p className="text-sm text-emerald-700">Ativadas neste aparelho.</p> : <button type="button" onClick={ativarPush} className="w-full rounded-xl bg-accent-500 py-2.5 text-sm font-semibold text-white">Ativar notificações</button>}
      </section>
      <section className="card space-y-2 p-4">
        <p className="flex items-center gap-2 font-semibold"><HardDrive className="h-4 w-4" /> Armazenamento do aparelho</p>
        {armaz ? (
          <p className="text-sm text-muted">
            {armaz.persistente ? "Protegido: o celular não apaga os dados do app por falta de espaço." : "Não protegido: o celular pode apagar os dados do app se faltar espaço. Instale o app na tela inicial e toque em Proteger."}
            {armaz.usadoMb != null ? ` Usado: ${armaz.usadoMb} MB.` : ""}{armaz.livreMb != null ? ` Livre para o app: ${armaz.livreMb} MB.` : ""}
          </p>
        ) : <p className="text-sm text-muted">Verificando…</p>}
        {armaz && !armaz.persistente && (
          <button type="button" onClick={async () => { const ok = await pedirArmazenamentoPersistente(); setArmaz(await situacaoArmazenamento()); aviso(ok ? "Armazenamento protegido." : "O navegador não permitiu. Instale o app na tela inicial e tente de novo.", ok ? "ok" : "erro"); }} className="w-full rounded-xl border border-line py-2.5 text-sm font-semibold">Proteger</button>
        )}
      </section>
      <section className="card space-y-2 p-4">
        <button type="button" onClick={sair} className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-3 text-sm font-semibold text-red-700"><LogOut className="h-4 w-4" /><Trash2 className="h-4 w-4" /> Sair e apagar os dados deste aparelho</button>
      </section>
      <p className="text-center text-[11px] text-muted">Os dados guardados neste aparelho ficam criptografados.</p>
    </div>
  );
}
