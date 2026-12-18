import Link from "next/link";
import { can } from "@/lib/rbac";
import { cn } from "@/lib/cn";
import type { Profile } from "@/lib/types";

type Aba = "funcionario" | "equipe" | "processos";

const ABAS: { k: Aba; href: string; label: string; ajuda: string; permissao: Parameters<typeof can>[1] }[] = [
  { k: "funcionario", href: "/relatorios/trabalho", label: "Por funcionário", ajuda: "diário ou mensal, de cada pessoa", permissao: "clientes.view" },
  { k: "equipe", href: "/relatorios/equipe", label: "Geral da equipe", ajuda: "números de todos no período", permissao: "metas.ver_equipe" },
  { k: "processos", href: "/relatorios/assessores", label: "Processos", ajuda: "processos recebidos por assessor", permissao: "clientes.ver_todos" },
];

/** Os três relatórios de trabalho numa só função do menu, separados por abas. */
export function RelatoriosAbas({ ativa, profile }: { ativa: Aba; profile: Profile }) {
  const visiveis = ABAS.filter((a) => can(profile, a.permissao));
  if (visiveis.length < 2) return null;
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Relatórios">
      {visiveis.map((a) => (
        <Link
          key={a.k}
          href={a.href}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition", a.k === ativa ? "border-accent-500 font-semibold text-fg" : "border-transparent text-muted hover:text-fg")}
        >
          {a.label}
          <span className="ml-1.5 hidden text-xs font-normal text-muted sm:inline">· {a.ajuda}</span>
        </Link>
      ))}
    </nav>
  );
}
