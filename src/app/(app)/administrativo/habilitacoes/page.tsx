import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CalendarClock, Download } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { date, maskDocumento, todayISO } from "@/lib/format";
import { CASO_STATUS } from "@/lib/constants";
import { carregarHabilitacoes, nomeMes, type Habilitacao } from "@/lib/habilitacoes";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { StatusCasoSelect } from "@/components/clientes/status-caso-select";
import { DossieButton } from "@/components/dossie/dossie-button";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Habilitações por mês" };

/** Habilitações separadas por mês: as feitas (data da habilitação) e as que serão feitas (fila "Para habilitação"). */
export default async function HabilitacoesPage({ searchParams }: { searchParams: Promise<{ ano?: string }> }) {
  const { profile } = await requirePermission("clientes.view");
  const { ano: anoParam } = await searchParams;
  const hoje = todayISO();
  const { meses, anos } = await carregarHabilitacoes();
  const listaAnos = [...new Set([hoje.slice(0, 4), ...anos])].sort().reverse();
  const ano = anoParam && /^\d{4}$/.test(anoParam) && listaAnos.includes(anoParam) ? anoParam : hoje.slice(0, 4);
  const doAno = meses.filter((m) => m.mes.startsWith(ano));
  const aFazerTotal = meses.reduce((a, m) => a + m.aFazer.length, 0);
  const feitasAno = doAno.reduce((a, m) => a + m.feitas.length, 0);
  const podeMudar = can(profile, "clientes.write");
  const restritos = can(profile, "processos.status_restritos");
  const contar = (a: string) => meses.filter((m) => m.mes.startsWith(a)).reduce((s, m) => s + m.feitas.length, 0);

  const tabela = (itens: Habilitacao[], feitas: boolean) => (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th>Cliente</th><th>Tipo</th><th>{feitas ? "Habilitado em" : "Na fila desde"}</th><th>Assessor</th>
            {feitas ? <><th>Habilitado por</th><th>Protocolo INSS</th><th>Estado atual</th></> : <th>Situação</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {itens.map((c) => (
            <tr key={c.id} className="align-top">
              <td><Link href={`/clientes/${c.cliente_id}`} className="font-semibold hover:text-brand-600">{c.cliente}</Link><div className="text-xs text-muted">{c.documento ? maskDocumento(c.documento) : "sem CPF"}</div></td>
              <td className="text-sm">{c.tipo}</td>
              <td className="whitespace-nowrap text-sm">{date(c.data)}</td>
              <td className="text-sm">{c.corretor ?? "—"}</td>
              {feitas ? (
                <>
                  <td className="whitespace-nowrap text-sm font-medium">{c.habilitado_por ?? <span className="font-normal text-muted">não registrado</span>}</td>
                  <td className="whitespace-nowrap text-sm">{c.protocolo_inss ?? "—"}</td>
                  <td className="max-w-xs text-sm">{c.situacao_atual ?? "—"}{c.status !== "habilitado" && <div className="mt-1"><StatusBadge options={CASO_STATUS} value={c.status} /></div>}</td>
                </>
              ) : (
                <td>{podeMudar ? <StatusCasoSelect casoId={c.id} status={c.status} podeRestritos={restritos} protocolo={c.protocolo_inss} situacao={c.situacao_atual} /> : <StatusBadge options={CASO_STATUS} value={c.status} />}</td>
              )}
              <td><DossieButton casoId={c.id} cliente={c.cliente} tipo={c.tipo} compacto /></td>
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
        title="Habilitações por mês"
        description="As habilitações feitas em cada mês (pela data da habilitação) e as que serão feitas (processos “Para habilitação”, pelo mês em que entraram na fila)."
        actions={<LinkButton href={`/api/habilitacoes?ano=${ano}`} variant="secondary" size="sm" prefetch={false}><Download className="h-4 w-4" /> Planilha de {ano}</LinkButton>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {listaAnos.map((a) => (
          <Link key={a} href={`/administrativo/habilitacoes?ano=${a}`} className={cn("rounded-full border px-3 py-1 text-sm font-semibold", a === ano ? "border-brand-600 bg-brand-700 text-white" : "border-line text-muted hover:bg-surface-2")}>
            {a} <span className={a === ano ? "text-white/80" : "text-muted"}>· {contar(a)}</span>
          </Link>
        ))}
        <span className="ml-auto text-sm text-muted"><b className="text-fg">{feitasAno}</b> habilitada(s) em {ano} · <b className="text-fg">{aFazerTotal}</b> na fila para habilitar agora</span>
      </div>

      {/* resumo do ano: um quadro por mês */}
      <div className="mb-6 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12">
        {Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, "0")}`).map((mes) => {
          const m = doAno.find((x) => x.mes === mes);
          const futuro = mes > hoje.slice(0, 7);
          return (
            <a key={mes} href={m ? `#m-${mes}` : undefined} className={cn("rounded-xl border border-line bg-surface px-2 py-2 text-center", m ? "hover:border-brand-300" : "opacity-60", futuro && "border-dashed")}>
              <span className="block text-[11px] font-semibold uppercase text-muted">{nomeMes(mes).slice(0, 3)}</span>
              <span className="block text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{m?.feitas.length ?? 0}</span>
              {(m?.aFazer.length ?? 0) > 0 && <span className="block text-[11px] font-semibold text-accent-600">+{m!.aFazer.length} na fila</span>}
            </a>
          );
        })}
      </div>

      {!doAno.length ? (
        <EmptyState icon={<BadgeCheck className="h-6 w-6" />} title={`Nenhuma habilitação em ${ano}`} description="Escolha outro ano acima." />
      ) : (
        doAno.map((m) => (
          <Card key={m.mes} id={`m-${m.mes}`} className="mb-6 scroll-mt-20">
            <CardHeader
              icon={<CalendarClock className="h-4 w-4" />}
              title={nomeMes(m.mes).replace(/^./, (c) => c.toUpperCase())}
              description={`${m.feitas.length} habilitada(s)${m.aFazer.length ? ` · ${m.aFazer.length} para habilitar` : ""}`}
            />
            {m.aFazer.length > 0 && (
              <div className="border-b border-line">
                <p className="px-5 pt-3 text-xs font-bold uppercase tracking-wide text-accent-600">Para habilitar ({m.aFazer.length})</p>
                {tabela(m.aFazer, false)}
              </div>
            )}
            {m.feitas.length > 0 && (
              <div>
                <p className="px-5 pt-3 text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Habilitadas ({m.feitas.length})</p>
                {tabela(m.feitas, true)}
              </div>
            )}
          </Card>
        ))
      )}
    </>
  );
}
