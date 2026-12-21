"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { funcaoDaTela } from "@/lib/funcoes-agrupadas";
import { cn } from "@/lib/cn";
import type { Profile } from "@/lib/types";

/** Abas da função juntada (`funcoes-agrupadas.ts`) no topo da tela: só aparecem quando a pessoa pode ver 2+ abas. */
export function AbasFuncao({ profile }: { profile: Profile }) {
  const pathname = usePathname();
  const funcao = funcaoDaTela(pathname, profile);
  if (!funcao) return null;
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label={funcao.nome}>
      {funcao.abas.map((a) => (
        <Link
          key={a.href}
          href={a.href}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition", a.href === pathname ? "border-accent-500 font-semibold text-fg" : "border-transparent text-muted hover:text-fg")}
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
