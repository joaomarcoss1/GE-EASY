import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { todayISO } from "@/lib/format";
import { addDays } from "@/components/dashboard/periods";
import { PageHeader } from "@/components/ui/page-header";
import { ResumoDiaForm, type ClienteRapido } from "@/components/comercial/resumo-dia-form";
import type { ResumoDiaInput } from "@/lib/actions/resumo-dia";
import { cn } from "@/lib/cn";
import { FileSpreadsheet, FileText, Sparkles } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { ResumoAutomatico } from "@/components/relatorios/resumo-automatico";
import { carregarRelatorioTrabalho } from "@/lib/relatorio-trabalho";
import { contagemVazia } from "@/lib/relatorio-trabalho/formato";

export const metadata: Metadata = { title: "Meu resumo do dia" };

/** Resumo do dia do consultor/assessor (hoje ou, para corrigir, ontem). */
export default async function MeuResumoPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { profile, userId } = await requireSession();
  if (!can(profile, "clientes.view")) redirect("/inicio?erro=permissao");
  const { dia: diaParam } = await searchParams;
  const hoje = todayISO();
  const ontem = addDays(hoje, -1);
  const dia = diaParam === "ontem" ? ontem : hoje;
  const ini = `${dia}T00:00:00-03:00`;
  const fim = `${addDays(dia, 1)}T00:00:00-03:00`;
  const supabase = await createClient();
  const mostrarExigencias = can(profile, "fichas.exigencias");
  // pendências resolvidas: quem trabalha com fichas de pendência ou de exigência (Vânia, Vitória)
  const mostrarPendencias = can(profile, "fichas.pendencias") || mostrarExigencias;
  const automatico = carregarRelatorioTrabalho(userId, dia, dia);
  const [{ data: atual }, { count: processos }, { count: ligacoes }, { count: visitas }, { count: documentos }, { data: cli }, { count: exigencias }, { count: habilitados }, { data: emExigencia }, { data: emPendencia }, { data: chegadas }] = await Promise.all([
    supabase.from("resumos_diarios").select("*").eq("usuario_id", userId).eq("data", dia).maybeSingle(),
    supabase.from("clientes").select("id", { count: "exact", head: true }).eq("consultor_id", userId).gte("created_at", ini).lt("created_at", fim),
    supabase.from("interacoes").select("id", { count: "exact", head: true }).eq("autor_id", userId).eq("tipo", "ligacao").gte("created_at", ini).lt("created_at", fim),
    supabase.from("visitas").select("id", { count: "exact", head: true }).eq("consultor_id", userId).gte("checkin_em", ini).lt("checkin_em", fim),
    supabase.from("documentos").select("id", { count: "exact", head: true }).eq("enviado_por", userId).gte("created_at", ini).lt("created_at", fim),
    supabase.from("clientes").select("id, nome, telefone, whatsapp").order("updated_at", { ascending: false }).limit(400),
    // exigências que a própria pessoa tirou de "exigência" hoje (mesma regra da meta exigencias_cumpridas)
    mostrarExigencias
      ? supabase.from("cliente_casos_historico").select("id", { count: "exact", head: true }).eq("usuario_id", userId).eq("de", "exigencia")
          .not("para", "in", "(exigencia,arquivo_morto,indeferido)").gte("em", ini).lt("em", fim)
      : Promise.resolve({ count: 0 }),
    // processos que a própria pessoa marcou como habilitados hoje
    mostrarExigencias
      ? supabase.from("cliente_casos").select("id", { count: "exact", head: true }).eq("habilitado_por", userId).eq("habilitado_em", dia)
      : Promise.resolve({ count: 0 }),
    // clientes com processo em exigência aparecem primeiro na lista de exigências resolvidas
    mostrarExigencias
      ? supabase.from("cliente_casos").select("cliente_id, clientes!inner(id, nome, telefone, whatsapp)").in("status", ["exigencia", "habilitacao", "em_analise"]).order("updated_at", { ascending: false }).limit(300)
      : Promise.resolve({ data: [] }),
    // clientes com processo em pendência aparecem primeiro na lista de pendências resolvidas
    mostrarPendencias
      ? supabase.from("cliente_casos").select("cliente_id, clientes!inner(id, nome, telefone, whatsapp)").in("status", ["pendencia", "em_analise"]).order("updated_at", { ascending: false }).limit(300)
      : Promise.resolve({ data: [] }),
    // visitas feitas pelo app de campo: chegadas nas paradas da rota (uma por parada)
    supabase.from("checkins").select("parada_id").eq("consultor_id", userId).eq("tipo", "chegada").gte("registrado_em", ini).lt("registrado_em", fim),
  ]);
  const sugestao = { processos: processos ?? 0, ligacoes: ligacoes ?? 0, visitas: (visitas ?? 0) + new Set(((chegadas ?? []) as { parada_id: string | null }[]).map((c) => c.parada_id ?? "")).size, documentos: documentos ?? 0, exigencias: exigencias ?? 0, habilitados: habilitados ?? 0 };
  const clientes: ClienteRapido[] = (cli ?? []).map((c) => ({ id: c.id as string, nome: c.nome as string, telefone: (c.whatsapp || c.telefone) as string | null }));
  const vistos = new Set<string>();
  const clientesExigencia: ClienteRapido[] = [
    ...((emExigencia ?? []) as unknown as { clientes: { id: string; nome: string; telefone: string | null; whatsapp: string | null } }[]).map((x) => ({ id: x.clientes.id, nome: x.clientes.nome, telefone: x.clientes.whatsapp || x.clientes.telefone })),
    ...clientes,
  ].filter((c) => !vistos.has(c.id) && !!vistos.add(c.id));
  const vistosP = new Set<string>();
  const clientesPendencia: ClienteRapido[] = [
    ...((emPendencia ?? []) as unknown as { clientes: { id: string; nome: string; telefone: string | null; whatsapp: string | null } }[]).map((x) => ({ id: x.clientes.id, nome: x.clientes.nome, telefone: x.clientes.whatsapp || x.clientes.telefone })),
    ...clientes,
  ].filter((c) => !vistosP.has(c.id) && !!vistosP.add(c.id));
  const { grupos: gruposAuto } = await automatico;
  const meu = gruposAuto.find((g) => g.usuario_id === userId) ?? { linhas: [], contagem: contagemVazia(), extras: [] };
  const mes = dia.slice(0, 7);
  const r = atual as (ResumoDiaInput & { enviado_em: string }) | null;
  const inicial: ResumoDiaInput = r
    ? {
        data: dia, processos_novos: r.processos_novos, processos_trabalhados: r.processos_trabalhados, ligacoes: r.ligacoes, visitas: r.visitas,
        documentos_coletados: r.documentos_coletados, pendencias_resolvidas: r.pendencias_resolvidas, exigencias_cumpridas: r.exigencias_cumpridas ?? 0, processos_habilitados: r.processos_habilitados ?? 0, exigencias_detalhe: r.exigencias_detalhe ?? [], pendencias_detalhe: r.pendencias_detalhe ?? [], ligacoes_detalhe: r.ligacoes_detalhe ?? [],
        avaliacao: r.avaliacao ?? null, atividades: r.atividades ?? "", dificuldades: r.dificuldades ?? "", plano_amanha: r.plano_amanha ?? "",
      }
    : {
        data: dia, processos_novos: sugestao.processos, processos_trabalhados: 0, ligacoes: sugestao.ligacoes, visitas: sugestao.visitas,
        documentos_coletados: sugestao.documentos, pendencias_resolvidas: 0, exigencias_cumpridas: sugestao.exigencias, processos_habilitados: sugestao.habilitados, exigencias_detalhe: [], pendencias_detalhe: [], ligacoes_detalhe: [], avaliacao: null, atividades: "", dificuldades: "", plano_amanha: "",
      };
  const aba = "rounded-lg px-3 py-1.5 text-sm font-semibold";

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Comercial"
        title="Meu resumo do dia"
        description={`${dia.split("-").reverse().join("/")} · o sistema monta o relatório com o que você fez; você só completa as ligações e o que fez por fora.`}
        actions={
          <div className="flex gap-1 rounded-xl border border-line bg-surface p-1">
            <Link href="/comercial/meu-resumo" className={cn(aba, dia === hoje ? "bg-brand-700 text-white" : "text-muted hover:bg-surface-2")}>Hoje</Link>
            <Link href="/comercial/meu-resumo?dia=ontem" className={cn(aba, dia === ontem ? "bg-brand-700 text-white" : "text-muted hover:bg-surface-2")}>Ontem</Link>
          </div>
        }
      />
      <Card className="mb-6">
        <CardHeader
          icon={<Sparkles className="h-4 w-4" />}
          title="Relatório automático do dia"
          description="Montado sozinho com o que você registrou no sistema: análises, status, encaminhamentos, documentos, fichas, habilitações, dossiês e anotações."
        />
        <ResumoAutomatico contagem={meu.contagem} extras={meu.extras} clientes={meu.linhas.length} vazio="Nada registrado no sistema neste dia ainda. O que você fizer nos processos e clientes aparece aqui automaticamente." />
        {meu.linhas.length > 0 && (
          <details className="border-t border-line px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-brand-700 dark:text-brand-300">Ver o que foi feito em cada cliente ({meu.linhas.length})</summary>
            <ul className="mt-3 divide-y divide-line">
              {meu.linhas.map((l) => (
                <li key={`${l.cliente_id}-${l.caso_id ?? ""}`} className="py-2 text-sm">
                  <Link href={`/clientes/${l.cliente_id}`} className="font-semibold hover:text-brand-600">{l.cliente_nome}</Link>
                  <span className="text-xs text-muted"> · {l.causa || "—"} · {l.status_atual}</span>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-muted">{l.pendencias}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
          <a href={`/api/relatorios/trabalho?tipo=dia&data=${dia}&formato=pdf`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface-2"><FileText className="h-4 w-4 text-red-700" /> PDF do dia</a>
          <a href={`/api/relatorios/trabalho?tipo=dia&data=${dia}&formato=xlsx`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface-2"><FileSpreadsheet className="h-4 w-4 text-green-700" /> Excel do dia</a>
          <a href={`/api/relatorios/trabalho?tipo=mes&mes=${mes}&formato=pdf`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface-2"><FileText className="h-4 w-4 text-red-700" /> PDF do mês</a>
          <Link href={`/relatorios/trabalho?tipo=mes&mes=${mes}`} className="inline-flex h-9 items-center rounded-xl px-3 text-sm font-semibold text-brand-700 hover:bg-surface-2 dark:text-brand-300">Ver relatório do mês →</Link>
        </div>
      </Card>
      <h2 className="mb-1 text-base font-bold">Complete o que o sistema não registrou</h2>
      <p className="mb-3 text-sm text-muted">Ligações, visitas e trabalho feito por fora (WhatsApp, atendimento presencial, ida ao INSS…). Os números já vêm preenchidos; ajuste se precisar e envie.</p>
      <ResumoDiaForm key={dia} inicial={inicial} clientes={clientes} sugestao={sugestao} mostrarExigencias={mostrarExigencias} clientesExigencia={clientesExigencia} mostrarPendencias={mostrarPendencias} clientesPendencia={clientesPendencia} data={dia} enviadoEm={r?.enviado_em ?? null} />
    </div>
  );
}
