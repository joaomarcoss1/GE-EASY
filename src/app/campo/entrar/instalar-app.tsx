"use client";
import { useEffect, useState } from "react";
import { Download, Share, Smartphone } from "lucide-react";

type EventoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Botão "Instalar o app" (Android/Chrome) ou o passo a passo do iPhone (Safari › Compartilhar › Adicionar à Tela de Início). */
export function InstalarApp() {
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [instalado, setInstalado] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    setInstalado(window.matchMedia("(display-mode: standalone)").matches);
    const antes = (e: Event) => { e.preventDefault(); setEvento(e as EventoInstalar); };
    const feito = () => { setInstalado(true); setEvento(null); };
    window.addEventListener("beforeinstallprompt", antes);
    window.addEventListener("appinstalled", feito);
    return () => { window.removeEventListener("beforeinstallprompt", antes); window.removeEventListener("appinstalled", feito); };
  }, []);

  if (instalado) return null;
  return (
    <div className="mt-5 rounded-2xl border border-white/15 bg-white/10 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold"><Smartphone className="h-4 w-4" /> Instale na tela inicial do celular</p>
      {evento ? (
        <button
          type="button"
          onClick={async () => { await evento.prompt(); const r = await evento.userChoice; if (r.outcome === "accepted") setInstalado(true); setEvento(null); }}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 py-3 font-bold text-white"
        >
          <Download className="h-4 w-4" /> Instalar o app EASY Campo
        </button>
      ) : ios ? (
        <p className="mt-2 text-white/80">No Safari, toque em <Share className="inline h-4 w-4" /> <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</p>
      ) : (
        <p className="mt-2 text-white/80">No Chrome, abra o menu <b>⋮</b> e toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</p>
      )}
    </div>
  );
}
