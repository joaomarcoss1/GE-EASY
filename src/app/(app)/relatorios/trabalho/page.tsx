import type { Metadata } from "next";
import Link from "next/link";
import { FileSpreadsheet, FileText, Info, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/format";
import { carregarRelatorioTrabalho } from "@/lib/relatorio-trabalho";
import { cpfBR, dataBR, periodoRelatorio } from "@/lib/relatorio-trabalho/formato";
import { PageHeader } from "@/components/ui/page-header";
import { RelatoriosAbas } from "@/components/relatorios/relatorios-abas";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ResumoAutomatico } from "@/components/relatorios/resumo-automatico";

export const metadata: Metadata = { title: "Relatório de trabalho" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Relatório diário ou mensal do que cada funcionário fez, no formato da planilha entregue à administração
 * (cliente, CPF, senha INSS, semana, causa, pendências, corretor, resolução, autodeclaração). Baixa em Excel ou PDF.
 */
export default async function RelatorioTrabalhoPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { profile, userId } = await requirePermission("clientes.view");
  const sp = await searchParams;
  const hoje = todayISO();
  const tipo = sp.tipo === "mes" ? "mes" : "dia";
  const p = periodoRelatorio(tipo, tipo === "mes" ? sp.mes : sp.data, hoje);
  const equipe = can(profile, "metas.ver_equipe");
  const podeSenha = can(profile, "clientes.write");
  const usuarioParam = equipe ? (sp.usuario === "todos" ? "todos" : sp.usuario && UUID_RE.test(sp.usuario) ? sp.usuario : userId) : userId;
  const supabase = await createClient();
  const [{ grupos, erro }, { data: membros }] = await Promise.all([
    carregarRelatorioTrabalho(usuarioParam === "todos" ? null : usuarioParam, p.de, p.ate),
    equipe ? supabase.from("membros").select("id, full_name, active, role").eq("active", true).order("full_name") : Promise.resolve({ data: [] }),
  ]);
  const pessoas = ((membros ?? []) as { id: string; full_name: string | null; role: string }[]).filter((m) => m.role !== "consultor_externo");
  const periodo = p.de === p.ate ? dataBR(p.de) : `${dataBR(p.de)} a ${dataBR(p.ate)}`;
  const totalLinhas = grupos.reduce((a, g) => a + g.linhas.length, 0);

  return (
    <>
      <PageHeader
        eyebrow="Relatórios"
        title="Relatórios"
        description={equipe
          ? "O que cada funcionário fez com os clientes, dia a dia ou no mês, no formato da planilha entregue à administração."
          : "O que você fez com os clientes, dia a dia ou no mês, pronto para entregar à administração."}
      />
      <RelatoriosAbas ativa="funcionario" profile={profile} />

      <Card className="mb-6">
        <form method="get" className="flex flex-col flex-wrap gap-3 p-4 sm:flex-row sm:items-end">
          <label className="block text-sm">
            <span className="label">Relatório</span>
            <select name="tipo" defaultValue={tipo} className="input">
              <option value="dia">Diário</option>
              <option value="mes">Mensal</option>
            </select>
          </label>
          <label className="block text-sm"><span className="label">Dia (diário)</span><input type="date" name="data" defaultValue={tipo === "dia" ? p.valor : hoje} max={hoje} className="input" /></label>
          <label className="block text-sm"><span className="label">Mês (mensal)</span><input type="month" name="mes" defaultValue={tipo === "mes" ? p.valor : hoje.slice(0, 7)} max={hoje.slice(0, 7)} className="input" /></label>
          {equipe && (
            <label className="block text-sm">
              <span className="label">Funcionário(a)</span>
              <select name="usuario" defaultValue={usuarioParam} className="input sm:w-56">
                <option value="todos">Todos (um por aba / página)</option>
                {pessoas.map((m) => <option key={m.id} value={m.id}>{m.full_name ?? "—"}</option>)}
              </select>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="h-10 rounded-xl bg-brand-700 px-5 text-sm font-semibold text-white hover:bg-brand-800">Ver na tela</button>
            <button type="submit" formAction="/api/relatorios/trabalho" name="formato" value="xlsx" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-surface-2">
              <FileSpreadsheet className="h-4 w-4 text-green-700" /> Baixar Excel
            </button>
            <button type="submit" formAction="/api/relatorios/trabalho" name="formato" value="pdf" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-surface-2">
              <FileText className="h-4 w-4 text-red-700" /> Baixar PDF
            </button>
          </div>
        </form>
        <p className="flex items-start gap-2 border-t border-line px-4 py-2.5 text-xs text-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Entra tudo o que foi registrado no sistema: mudança de status, encaminhamentos, fichas de pendência/exigência, documentos anexados
            ou marcados como enviados, exigências resolvidas no resumo do dia, dossiês e anotações no cliente. O que cada um completa no resumo do dia (ligações e trabalho fora do sistema) também entra.{podeSenha
              ? " A senha INSS sai sempre no Excel e no PDF (uso interno); cada download fica registrado."
              : " A senha INSS só sai no arquivo para quem pode vê-la na ficha do cliente."}
          </span>
        </p>
      </Card>

      {erro ? (
        <EmptyState title="Não foi possível gerar" description={erro} />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted"><b className="text-fg">{p.titulo}</b> · {periodo} · {totalLinhas} cliente(s)</p>
          {grupos.length === 0 && (
            <EmptyState icon={<Users className="h-6 w-6" />} title="Nenhuma atividade registrada neste período" description="Quando a pessoa mexer em processos, fichas ou documentos pelo sistema, o trabalho aparece aqui." />
          )}
          {grupos.map((g) => (
            <Card key={g.usuario_id} className="mb-6">
              <CardHeader icon={<Users className="h-4 w-4" />} title={g.nome} description={`${g.linhas.length} cliente(s) · ${g.linhas.reduce((a, l) => a + l.acoes, 0)} registro(s) no sistema`} />
              <ResumoAutomatico contagem={g.contagem} extras={g.extras} clientes={g.linhas.length} />
              {g.linhas.length > 0 && <div className="overflow-x-auto border-t border-line">
                <table className="table-base text-[13px]">
                  <thead>
                    <tr><th>Item</th><th>Nome do cliente</th><th>CPF</th><th>Semana</th><th>Causa</th><th>Pendências</th><th>Corretor</th><th>Resolução</th><th>Autodeclaração</th></tr>
                  </thead>
                  <tbody>
                    {g.linhas.map((l, i) => (
                      <tr key={`${l.cliente_id}-${l.caso_id ?? ""}`} className="align-top">
                        <td className="tabular-nums text-muted">{i + 1}</td>
                        <td className="min-w-[12rem]"><Link href={`/clientes/${l.cliente_id}`} className="font-semibold hover:text-brand-600">{l.cliente_nome}</Link><div className="text-[11px] text-muted">{l.status_atual}</div></td>
                        <td className="whitespace-nowrap tabular-nums">{cpfBR(l.cpf) || "—"}</td>
                        <td className="text-center tabular-nums">{l.semana}</td>
                        <td className="min-w-[8rem]">{l.causa || "—"}</td>
                        <td className="min-w-[18rem] max-w-xl whitespace-pre-line text-xs leading-relaxed">{l.pendencias}</td>
                        <td>{l.corretor || "—"}</td>
                        <td className="whitespace-nowrap tabular-nums">{dataBR(l.resolucao) || "—"}</td>
                        <td className="whitespace-nowrap tabular-nums">{dataBR(l.autodeclaracao) || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
            </Card>
          ))}
        </>
      )}
    </>
  );
}
