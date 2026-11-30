import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightLeft, Database, FileBarChart, FileCheck2, Scale } from "lucide-react";
import { requireArea } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { getProfileMap } from "@/lib/data";
import { ENCAMINHAMENTO_STATUS } from "@/lib/constants";
import { date, dateTime, num, todayISO } from "@/lib/format";
import { currentMonth, monthLong } from "@/components/dashboard/periods";
import { fetchAll } from "@/components/dashboard/fetch-all";
import { PainelProcessos } from "@/components/administrativo/painel-processos";
import { PainelEquipe } from "@/components/administrativo/painel-equipe";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/button";

export const metadata: Metadata = { title: "Administrativo" };

const somaDias = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00-03:00`).getTime() + n * 86400_000).toISOString();

function Secao({ titulo, tag }: { titulo: string; tag: string }) {
  return (
    <div className="mb-3 mt-8 flex items-center gap-3 first:mt-0">
      <h2 className="text-lg font-bold">{titulo}</h2>
      <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">{tag}</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Painel administrativo: processos dos clientes, metas e movimentações da equipe e a base documental. */
export default async function AdministrativoPage() {
  const { profile, userId } = await requireArea("administrativo");
  const supabase = await createClient();
  const hoje = todayISO();
  // metas e movimentações de todos: só master e "metas.ver_equipe"; os demais veem só as próprias
  const verEquipe = can(profile, "metas.ver_equipe");
  const [{ count: fila }, { count: transferidos }, { count: vencendo }, pendentes, { data: recentes }, { data: encaminhamentos }, nomes] = await Promise.all([
    supabase.from("documentos").select("id", { count: "exact", head: true }).in("analise_status", ["enviado", "em_analise"]).eq("marcado_enviado", false).not("cliente_id", "is", null),
    supabase.from("clientes").select("id", { count: "exact", head: true }).eq("status_cadastro", "transferido_administrativo"),
    supabase.from("clientes").select("id", { count: "exact", head: true }).eq("status_cadastro", "pendente_documentacao").lte("prazo_documentacao", somaDias(hoje, 7)),
    fetchAll<{ consultor_id: string | null }>((from, to) => supabase.from("clientes").select("consultor_id").eq("status_cadastro", "pendente_documentacao").eq("carteira", "consultor").range(from, to)),
    supabase.from("clientes").select("id, nome, transferido_em, consultor_original_id").eq("status_cadastro", "transferido_administrativo").order("transferido_em", { ascending: false }).limit(8),
    can(profile, "processos.view")
      ? supabase.from("processos").select("id, titulo, situacao_encaminhamento, encaminhado_em").not("situacao_encaminhamento", "is", null).order("encaminhado_em", { ascending: false }).limit(8)
      : Promise.resolve({ data: [] as { id: string; titulo: string; situacao_encaminhamento: string; encaminhado_em: string }[] }),
    getProfileMap(),
  ]);
  const porConsultor = new Map<string, number>();
  for (const p of pendentes) if (p.consultor_id) porConsultor.set(p.consultor_id, (porConsultor.get(p.consultor_id) ?? 0) + 1);
  const ranking = [...porConsultor.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <>
      <PageHeader
        eyebrow="Área administrativa"
        title="Painel administrativo"
        description={`Processos dos clientes, filas dos setores e o andamento da equipe · ${monthLong(currentMonth())}`}
        actions={
          <>
            {verEquipe && <LinkButton href="/relatorios/equipe" variant="secondary"><FileBarChart className="h-4 w-4" />Relatório da equipe</LinkButton>}
            <LinkButton href="/administrativo/base" variant="secondary"><Database className="h-4 w-4" />Base de clientes</LinkButton>
            {can(profile, "documentacao.analisar") && <LinkButton href="/administrativo/documentacao" variant="accent"><FileCheck2 className="h-4 w-4" />Central de documentação</LinkButton>}
          </>
        }
      />

      <Secao titulo="Processos" tag="agora" />
      <PainelProcessos docsConferir={fila ?? 0} />

      <Secao titulo={verEquipe ? "Equipe: metas e movimentações" : "Minha meta e movimentações"} tag={monthLong(currentMonth())} />
      <PainelEquipe todas={verEquipe} userId={userId} />

      <Secao titulo="Base e documentação" tag="cadastros" />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Pendências de documentação por assessor" description={`${num(pendentes.length)} cliente(s) · ${num(vencendo ?? 0)} vencendo em 7 dias`} />
          {ranking.length === 0 ? <EmptyState title="Sem pendências" /> : (
            <ul className="divide-y divide-line text-sm">
              {ranking.map(([id, n]) => (
                <li key={id} className="flex justify-between px-5 py-2.5"><Link href={`/administrativo/base?consultor=${id}&cadastro=pendente_documentacao`} className="hover:text-brand-600">{nomes.get(id)?.full_name ?? "Assessor"}</Link><b>{n}</b></li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader icon={<ArrowRightLeft className="h-4 w-4" />} title="Transferidos (prazo esgotado)" description={`${num(transferidos ?? 0)} na base administrativa`} />
          {(recentes ?? []).length === 0 ? <EmptyState title="Nenhum transferido" /> : (
            <ul className="divide-y divide-line text-sm">
              {(recentes ?? []).map((c) => (
                <li key={c.id} className="px-5 py-2.5">
                  <Link href={`/clientes/${c.id}`} className="font-medium hover:text-brand-600">{c.nome}</Link>
                  <p className="text-xs text-muted">{dateTime(c.transferido_em)} · de {c.consultor_original_id ? (nomes.get(c.consultor_original_id)?.full_name ?? "consultor") : "—"}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {can(profile, "processos.view") && (
          <Card>
            <CardHeader title="Encaminhamentos ao jurídico" icon={<Scale className="h-4 w-4" />} />
            {(encaminhamentos ?? []).length === 0 ? <EmptyState title="Nenhum encaminhamento" /> : (
              <ul className="divide-y divide-line text-sm">
                {(encaminhamentos ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                    <span className="min-w-0"><Link href={`/processos/${p.id}`} className="block truncate font-medium hover:text-brand-600">{p.titulo}</Link><span className="text-xs text-muted">{date(p.encaminhado_em)}</span></span>
                    <StatusBadge options={ENCAMINHAMENTO_STATUS} value={p.situacao_encaminhamento} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
