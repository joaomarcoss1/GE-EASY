import type { Metadata } from "next";
import Link from "next/link";
import { AlarmClock, CalendarClock } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { date, daysUntil, todayISO } from "@/lib/format";
import { PRAZO_TIPOS, rotuloSetor, rotuloTipoPrazo, type PrazoOperacional } from "@/lib/prazos-operacionais";
import { SETORES_PROCESSO, type Option } from "@/lib/constants";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { FilterSelect, SegmentTabs } from "@/components/ui/filters";
import { addDays } from "@/components/agenda/date-utils";

export const metadata: Metadata = { title: "Prazos dos processos" };

/**
 * Prazos de documentação e de processos (exigência do INSS, perícia, avaliação social, itens de ficha, prazo do processo,
 * documentação do cadastro) com o setor responsável. Cada pessoa vê os seus; quem vê todos os clientes vê todos.
 * Os mesmos prazos geram alertas diários ao setor e aparecem na Agenda (e no Google Agenda de quem conectou).
 */
export default async function PrazosProcessosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { profile } = await requirePermission("clientes.view");
  const sp = await searchParams;
  const hoje = todayISO();
  const verTodos = can(profile, "clientes.ver_todos");
  const escopo = verTodos && sp.escopo === "todos" ? "todos" : "meus";
  const tipo = PRAZO_TIPOS.some((t) => t.value === sp.tipo) ? sp.tipo : undefined;
  const setor = SETORES_PROCESSO.some((s) => s.value === sp.setor) ? sp.setor : undefined;

  const supabase = await createClient();
  const { data } = await supabase.rpc("prazos_operacionais", { p_de: addDays(hoje, -60), p_ate: addDays(hoje, 90) });
  const todos = (data ?? []) as PrazoOperacional[];
  const lista = todos.filter((p) => (escopo === "todos" || p.meu) && (!tipo || p.tipo === tipo) && (!setor || p.setor === setor));
  const vencidos = lista.filter((p) => p.data < hoje);
  const semana = lista.filter((p) => p.data >= hoje && p.data <= addDays(hoje, 7));
  const depois = lista.filter((p) => p.data > addDays(hoje, 7));

  const escopos: Option[] = [
    { value: "meus", label: "Do meu setor" },
    ...(verTodos ? [{ value: "todos", label: "Todos" }] : []),
  ];

  const prazo = (d: string) => {
    const n = daysUntil(d);
    if (n < 0) return <Badge tone="red">Vencido há {-n} dia(s)</Badge>;
    if (n === 0) return <Badge tone="red">Hoje</Badge>;
    if (n <= 3) return <Badge tone="amber">Em {n} dia(s)</Badge>;
    return <Badge tone="slate">Em {n} dias</Badge>;
  };

  const tabela = (itens: PrazoOperacional[]) => (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr><th>Data</th><th>Prazo</th><th>Cliente</th><th>O quê</th><th>Setor</th></tr>
        </thead>
        <tbody>
          {itens.map((p) => (
            <tr key={p.chave}>
              <td className="whitespace-nowrap text-sm">
                <div className="font-medium">{date(p.data)}</div>
                {prazo(p.data)}
              </td>
              <td className="text-sm">
                <div className="font-medium">{p.titulo}</div>
                <div className="text-xs text-muted">{rotuloTipoPrazo(p.tipo)}</div>
              </td>
              <td className="text-sm">
                <Link href={`/clientes/${p.cliente_id}`} className="font-medium hover:text-brand-600 hover:underline">{p.cliente_nome ?? "Cliente"}</Link>
              </td>
              <td className="max-w-md text-sm text-muted"><span className="line-clamp-2">{p.detalhe ?? "—"}</span></td>
              <td className="whitespace-nowrap text-sm">
                {rotuloSetor(p.setor)}
                {p.meu && <div className="text-xs font-semibold text-brand-600 dark:text-brand-300">comigo</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <PageHeader
        eyebrow="Administrativo"
        title="Prazos dos processos"
        description="Exigências do INSS, perícias, avaliações sociais, itens de ficha com prazo, prazos dos processos e documentação do cadastro. O setor responsável recebe alerta 3 dias antes, 1 dia antes, no dia e enquanto estiver vencido."
        actions={
          <LinkButton href="/agenda" variant="secondary">
            <CalendarClock className="h-4 w-4" /> Ver na agenda
          </LinkButton>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {escopos.length > 1 && <SegmentTabs param="escopo" options={escopos} />}
        <FilterSelect param="tipo" options={PRAZO_TIPOS} allLabel="Todos os tipos" />
        <FilterSelect param="setor" options={SETORES_PROCESSO.map((s) => ({ value: s.value, label: s.label }))} allLabel="Todos os setores" />
      </div>

      {lista.length === 0 ? (
        <Card>
          <EmptyState
            icon={<AlarmClock className="h-6 w-6" />}
            title="Nenhum prazo por aqui"
            description="Prazos aparecem quando um processo entra em exigência, tem perícia/avaliação marcada, recebe um prazo em “Editar processo” ou quando uma ficha tem item com prazo."
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {vencidos.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader icon={<AlarmClock className="h-4 w-4" />} title={`Vencidos (${vencidos.length})`} description="Últimos 60 dias. Resolva ou atualize o prazo no processo." />
              {tabela(vencidos)}
            </Card>
          )}
          {semana.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader icon={<CalendarClock className="h-4 w-4" />} title={`Próximos 7 dias (${semana.length})`} />
              {tabela(semana)}
            </Card>
          )}
          {depois.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader icon={<CalendarClock className="h-4 w-4" />} title={`Depois (${depois.length})`} description="Até 90 dias." />
              {tabela(depois)}
            </Card>
          )}
        </div>
      )}
    </>
  );
}
