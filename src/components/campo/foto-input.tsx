"use client";
import { useRef, useState } from "react";
import { Camera, Check } from "lucide-react";
import { carimbar, carregarImagem, paraJpeg } from "@/lib/campo/imagem";

/** Foto mais velha que isso não é aceita como prova (foto tirada na hora tem a data de agora). */
const MAX_IDADE_MS = 15 * 60_000;

/**
 * Foto pela câmera (comprovante, hodômetro, selfie, checklist), comprimida no aparelho.
 * `carimbo`: linhas gravadas na foto (data/hora, placa, GPS). `exigirNaHora`: recusa foto antiga da galeria.
 */
export function FotoInput({ label, onFoto, frontal = false, carimbo, exigirNaHora = false, maxBytes = 700_000, compacto = false }: {
  label: string;
  onFoto: (b: Blob | null) => void;
  frontal?: boolean;
  carimbo?: () => string[];
  exigirNaHora?: boolean;
  maxBytes?: number;
  compacto?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [ok, setOk] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture={frontal ? "user" : "environment"}
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (exigirNaHora && f.lastModified && Date.now() - f.lastModified > MAX_IDADE_MS) {
            setErro("Esta foto é antiga. Tire a foto agora, pela câmera.");
            setOk(false);
            onFoto(null);
            return;
          }
          setErro(null);
          const c = await carregarImagem(f);
          if (carimbo) carimbar(c, carimbo());
          const { blob } = await paraJpeg(c, maxBytes);
          onFoto(blob);
          setOk(true);
        }}
      />
      <button type="button" onClick={() => ref.current?.click()} className={`flex w-full items-center justify-center gap-2 rounded-xl border border-dashed ${ok ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200" : "border-line"} ${compacto ? "px-2 py-2 text-xs" : "py-2.5 text-sm"} font-semibold`}>
        {ok ? <Check className="h-4 w-4 text-emerald-600" /> : <Camera className="h-4 w-4" />} {label}
      </button>
      {erro && <p className="mt-1 text-xs text-red-600">{erro}</p>}
    </div>
  );
}
