import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { formatCNJ } from "@/lib/juridico/cnj";
import { toSpIso } from "@/components/agenda/date-utils";
import { deleteCalendarEvent, getAccessToken, upsertCalendarEvent, type CalendarEventInput } from "@/lib/google";
import { descricaoPrazo, tituloPrazo, type PrazoOperacional } from "@/lib/prazos-operacionais";

/** Prazo => evento de dia inteiro no vencimento, com lembretes 2 dias e 1 dia antes (9h). */
function prazoParaEvento(p: {
  id: string;
  descricao: string;
  data_fim: string;
  fatal: boolean;
  observacoes?: string | null;
  processo?: { id: string; titulo: string; numero_cnj: string | null } | null;
}): CalendarEventInput {
  const proc = p.processo;
  return {
    titulo: `${p.fatal ? "PRAZO FATAL" : "Prazo"}: ${p.descricao}${proc ? ` — ${proc.titulo}` : ""}`.slice(0, 200),
    descricao: [
      proc?.numero_cnj ? `Processo ${formatCNJ(proc.numero_cnj)}` : null,
      p.observacoes,
      proc ? `${env.siteUrl}/processos/${proc.id}` : `${env.siteUrl}/prazos`,
    ]
      .filter(Boolean)
      .join("\n"),
    inicio: p.data_fim,
    fim: p.data_fim,
    dia_inteiro: true,
    lembretes: [2340, 900],
    cor: p.fatal ? "11" : "5",
  };
}

const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/**
 * Mantém o evento do prazo no Google Agenda do responsável (cria, atualiza ou remove).
 * `antes` informa o responsável/evento anteriores (troca de responsável). Nunca lança.
 */
export async function sincronizarPrazoGoogle(db: SupabaseClient, prazoId: string, antes?: { responsavel_id: string | null; google_event_id: string | null } | null) {
  try {
    const { data } = await db
      .from("prazos")
      .select("id, descricao, data_fim, fatal, status, observacoes, responsavel_id, google_event_id, processos(id, titulo, numero_cnj)")
      .eq("id", prazoId)
      .maybeSingle();
    if (!data) return;
    let gid: string | null = data.google_event_id;
    if (antes?.google_event_id && antes.responsavel_id && antes.responsavel_id !== data.responsavel_id) {
      await deleteCalendarEvent(antes.responsavel_id, antes.google_event_id);
      gid = null;
    }
    if (data.status !== "pendente" || !data.responsavel_id) {
      if (gid && data.responsavel_id) await deleteCalendarEvent(data.responsavel_id, gid);
      if (data.google_event_id) await db.from("prazos").update({ google_event_id: null }).eq("id", data.id);
      return;
    }
    const novo = await upsertCalendarEvent(
      data.responsavel_id,
      prazoParaEvento({ ...data, processo: one(data.processos as unknown as { id: string; titulo: string; numero_cnj: string | null } | null) }),
      gid,
    );
    if (novo !== data.google_event_id) await db.from("prazos").update({ google_event_id: novo }).eq("id", data.id);
  } catch (err) {
    console.error("[agenda.prazo.google]", err instanceof Error ? err.message : err);
  }
}

/** Remove o evento do prazo (antes de excluir o prazo). */
export async function removerPrazoGoogle(responsavelId: string | null, googleEventId: string | null) {
  if (!responsavelId || !googleEventId) return;
  try {
    await deleteCalendarEvent(responsavelId, googleEventId);
  } catch (err) {
    console.error("[agenda.prazo.google.delete]", err instanceof Error ? err.message : err);
  }
}

/**
 * Envia ao Google Agenda os prazos pendentes e compromissos futuros ainda não sincronizados
 * dos usuários informados (que têm a conta Google conectada).
 */
export async function sincronizarPendentesAgenda(db: SupabaseClient, todos: string[], limite = 40, prazoFinal = Date.now() + 40_000) {
  const resultado = { prazos: 0, eventos: 0, falhas: 0 };
  // Só quem tem a conexão Google válida (um token revogado não pode travar a fila dos demais)
  const usuarios: string[] = [];
  for (const u of todos) {
    if (Date.now() > prazoFinal) break;
    if (await getAccessToken(u).catch(() => null)) usuarios.push(u);
  }
  if (!usuarios.length) return resultado;
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const { data: prazos } = await db
    .from("prazos")
    .select("id")
    .eq("status", "pendente")
    .gte("data_fim", hoje)
    .is("google_event_id", null)
    .in("responsavel_id", usuarios)
    .order("data_fim")
    .limit(limite);
  for (const p of prazos ?? []) {
    if (prazoFinal - Date.now() < 12_000) return resultado;
    await sincronizarPrazoGoogle(db, p.id);
    const { data: ok } = await db.from("prazos").select("google_event_id").eq("id", p.id).maybeSingle();
    if (ok?.google_event_id) resultado.prazos++;
    else resultado.falhas++;
  }
  const { data: eventos } = await db
    .from("agenda_eventos")
    .select("id, titulo, descricao, local, inicio, fim, dia_inteiro, lembrete_minutos, responsavel_id")
    .eq("status", "agendado")
    .gte("fim", new Date().toISOString())
    .is("google_event_id", null)
    .in("responsavel_id", usuarios)
    .order("inicio")
    .limit(limite);
  for (const e of eventos ?? []) {
    if (prazoFinal - Date.now() < 12_000) return resultado;
    try {
      const gid = await upsertCalendarEvent(e.responsavel_id!, {
        titulo: e.titulo,
        descricao: e.descricao,
        local: e.local,
        inicio: toSpIso(e.inicio),
        fim: toSpIso(e.fim),
        dia_inteiro: e.dia_inteiro,
        lembrete_minutos: e.lembrete_minutos,
      });
      if (gid) {
        await db.from("agenda_eventos").update({ google_event_id: gid }).eq("id", e.id);
        resultado.eventos++;
      } else resultado.falhas++;
    } catch {
      resultado.falhas++;
    }
  }
  return resultado;
}

/**
 * Prazos de documentação e de processos (exigência, perícia, avaliação, fichas, prazo do processo) no Google Agenda de
 * cada responsável conectado: cria, atualiza quando a data ou o título mudam e remove os que deixaram de existir.
 * Usa o cliente service role (`_prazos_operacionais` e `agenda_google_itens` não são do usuário): só chame após autorizar.
 */
export async function sincronizarPrazosOperacionaisGoogle(admin: SupabaseClient, usuarios: string[], limite = 60, prazoFinal = Date.now() + 40_000) {
  const resultado = { criados: 0, atualizados: 0, removidos: 0, falhas: 0 };
  if (!usuarios.length) return resultado;
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const ate = new Date(Date.now() - 3 * 3600_000 + 90 * 86400_000).toISOString().slice(0, 10);
  const { data: vinculos } = await admin.from("empresa_membros").select("empresa_id, user_id").eq("ativo", true).in("user_id", usuarios);
  const porEmpresa = new Map<string, string[]>();
  for (const v of vinculos ?? []) porEmpresa.set(v.empresa_id as string, [...(porEmpresa.get(v.empresa_id as string) ?? []), v.user_id as string]);
  let ops = 0;
  for (const [empresa, pessoas] of porEmpresa) {
    const { data: prazos, error } = await admin.rpc("_prazos_operacionais", { p_empresa: empresa, p_de: hoje, p_ate: ate });
    if (error) {
      console.error("[agenda.prazos-op]", error.message);
      resultado.falhas++;
      continue;
    }
    const lista = (prazos ?? []) as (PrazoOperacional & { responsaveis: string[] })[];
    const { data: atuais } = await admin.from("agenda_google_itens").select("user_id, chave, google_event_id, data, titulo").eq("empresa_id", empresa).in("user_id", pessoas);
    const enviados = new Map((atuais ?? []).map((a) => [`${a.user_id}|${a.chave}`, a as { user_id: string; chave: string; google_event_id: string; data: string; titulo: string }]));
    const desejados = new Set<string>();
    for (const p of lista) {
      for (const u of p.responsaveis ?? []) {
        if (!pessoas.includes(u)) continue;
        const k = `${u}|${p.chave}`;
        desejados.add(k);
        const titulo = tituloPrazo(p).slice(0, 200);
        const atual = enviados.get(k);
        if (atual && atual.data === p.data && atual.titulo === titulo) continue;
        if (ops >= limite || prazoFinal - Date.now() < 12_000) return resultado;
        ops++;
        try {
          const gid = await upsertCalendarEvent(
            u,
            {
              titulo,
              descricao: [descricaoPrazo(p), `${env.siteUrl}/clientes/${p.cliente_id}`].join("\n"),
              inicio: p.data,
              fim: p.data,
              dia_inteiro: true,
              lembretes: [2340, 900],
              cor: p.tipo === "exigencia" ? "11" : "5",
            },
            atual?.google_event_id ?? null,
          );
          if (!gid) {
            resultado.falhas++;
            continue;
          }
          await admin
            .from("agenda_google_itens")
            .upsert({ user_id: u, chave: p.chave, empresa_id: empresa, google_event_id: gid, data: p.data, titulo, updated_at: new Date().toISOString() });
          if (atual) resultado.atualizados++;
          else resultado.criados++;
        } catch {
          resultado.falhas++;
        }
      }
    }
    // Saíram da lista: prazo cumprido/removido (apaga o evento futuro) ou já passou (só esquece o vínculo)
    for (const [k, a] of enviados) {
      if (desejados.has(k)) continue;
      if (ops >= limite || prazoFinal - Date.now() < 12_000) return resultado;
      ops++;
      try {
        if (a.data >= hoje) await deleteCalendarEvent(a.user_id, a.google_event_id);
        await admin.from("agenda_google_itens").delete().eq("user_id", a.user_id).eq("chave", a.chave);
        resultado.removidos++;
      } catch {
        resultado.falhas++;
      }
    }
  }
  return resultado;
}
