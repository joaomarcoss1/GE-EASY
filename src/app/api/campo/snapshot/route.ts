import { getProfileMap } from "@/lib/data";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { parametrosRotas } from "@/lib/parametros";
import { onlyDigits, todayISO } from "@/lib/format";
import { custoPercurso, kmEstimado } from "@/lib/geo";
import { protegerApi } from "@/lib/api-auth";
import { fetchAll } from "@/components/dashboard/fetch-all";
import { podeUsarCampo } from "@/lib/campo/acesso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pacote de dados do app de campo (guardado CRIPTOGRAFADO no aparelho para funcionar sem internet):
 * rotas do consultor (hoje, em andamento e próximos 7 dias) com paradas, carteira com a contagem
 * regressiva dos 45 dias, documentos exigidos, termo LGPD vigente e contadores do painel.
 * Só dados do próprio consultor (o RLS garante) e documentos mascarados.
 */
export async function GET() {
  const session = await getSession();
  const bloqueio = await protegerApi(session);
  if (bloqueio) return bloqueio;
  if (!session) return NextResponse.json({ mensagem: "Sessão expirada." }, { status: 401 });
  if (!session.empresa || !session.profile.active) return NextResponse.json({ revogado: true }, { status: 410 });
  if (!podeUsarCampo(session.profile)) return NextResponse.json({ mensagem: "Sem acesso ao app de campo." }, { status: 403 });
  const me = session.userId;
  const db = await createClient({ origem: "app" });
  // carteira: clientes de quem usa o app como consultor OU como assessor (clientes.assessor_id → assessores.user_id)
  const { data: meusAss } = await db.from("assessores").select("id").eq("user_id", me).eq("ativo", true);
  const assIds = (meusAss ?? []).map((a) => a.id as string);
  const daCarteira = `consultor_id.eq.${me}${assIds.length ? `,assessor_id.in.(${assIds.join(",")})` : ""}`;
  const hoje = todayISO();
  const ate = new Date(Date.now() + 8 * 86400_000).toISOString().slice(0, 10);
  const ontem = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
  const [{ data: rotas }, { data: pend }, { data: carteira }, { data: tipos }, { data: termo }, { count: despesas }, parametros] = await Promise.all([
    db.from("rotas").select("id, nome, data, status, objetivo, iniciada_em, km_planejado, veiculo_id, objetivo_tipo, cidades, corretores, participantes, exige_checklist").eq("consultor_id", me)
      .or(`status.eq.em_andamento,and(status.eq.planejada,data.gte.${hoje},data.lte.${ate}),and(status.eq.concluida,data.gte.${ontem})`).order("data").limit(20),
    db.from("clientes").select("id, nome, cidade, prazo_documentacao, status_cadastro").or(daCarteira).is("excluido_em", null).eq("status_cadastro", "pendente_documentacao").order("prazo_documentacao").limit(40),
    fetchAll<{ id: string; nome: string; documento: string | null; cidade: string | null; status_cadastro: string; telefone: string | null; tipo_acao: string | null }>((from, to) =>
      db.from("clientes").select("id, nome, documento, cidade, status_cadastro, telefone, tipo_acao").or(daCarteira).is("excluido_em", null).order("updated_at", { ascending: false }).range(from, to) as never, 3000).then((data) => ({ data })),
    db.from("documento_tipos").select("categoria, nome, obrigatorio, aplica_pf, aplica_pj, escopo, tipos_acao, destinos").eq("ativo", true).order("ordem"),
    db.from("configuracoes").select("valor").eq("chave", "lgpd_termo").maybeSingle(),
    db.from("despesas_rota").select("id", { count: "exact", head: true }).eq("consultor_id", me).eq("status", "lancada"),
    parametrosRotas(),
  ]);
  const ids = (rotas ?? []).map((r) => r.id);
  const veicIds = [...new Set((rotas ?? []).map((r) => r.veiculo_id).filter((x): x is string => !!x))];
  const corretorIds = [...new Set((rotas ?? []).flatMap((r) => (r.corretores ?? []) as string[]))];
  const [{ data: paradas }, { data: checkins }, { data: veiculos }, { data: checklists }, { data: assinaturas }, { data: corretoresRows }, perfis] = ids.length
    ? await Promise.all([
        db.from("rota_paradas").select("id, rota_id, ordem, tipo, cliente_id, titulo, endereco, cidade, uf, lat, lng, raio_m, janela_inicio, janela_fim, objetivo, obrigatoria, status").in("rota_id", ids).order("ordem"),
        db.from("checkins").select("id, rota_id, parada_id, tipo, registrado_em, resultado, dentro_do_raio").in("rota_id", ids).order("registrado_em"),
        veicIds.length ? db.from("veiculos").select("id, descricao, placa, consumo_km_l").in("id", veicIds) : Promise.resolve({ data: [] }),
        db.from("rota_checklists").select("rota_id, momento, km, avaria, avaria_descricao").in("rota_id", ids),
        db.from("rota_assinaturas").select("rota_id, nome").in("rota_id", ids),
        corretorIds.length ? db.from("assessores").select("id, nome").in("id", corretorIds) : Promise.resolve({ data: [] }),
        getProfileMap(),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, new Map()];
  /** Veículo e previsão de km/combustível da rota (km planejado ou linha reta × fator entre as paradas) */
  const extras = (r: { veiculo_id: string | null; km_planejado: number | null }, ps: { lat: number | null; lng: number | null }[]) => {
    const v = (veiculos ?? []).find((x) => x.id === r.veiculo_id) ?? null;
    const pts = ps.filter((p) => p.lat != null && p.lng != null).map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }));
    const km = r.km_planejado != null ? Number(r.km_planejado) : pts.length >= 2 ? kmEstimado(pts, parametros.fator_rodoviario) : null;
    const consumo = Number(v?.consumo_km_l ?? parametros.consumo_km_l);
    const c = km != null ? custoPercurso(km, { consumoKmL: consumo, precoCombustivel: parametros.preco_combustivel, valorKm: parametros.valor_km, modo: parametros.reembolso_modo }) : null;
    return {
      veiculo: v ? { descricao: v.descricao, placa: v.placa, consumo_km_l: consumo } : null,
      previsao: km != null && c ? { km, litros: c.litros, combustivel: c.combustivel, consumo_km_l: consumo } : null,
    };
  };
  // Uma única ida ao banco para até 30 clientes, em vez de uma RPC por cliente.
  const pendIds = (pend ?? []).slice(0, 30).map((c) => c.id);
  const { data: faltando } = pendIds.length
    ? await db.rpc("situacao_documental_lote", { p_clientes: pendIds })
    : { data: [] as { cliente_id: string; faltando: string[] }[] };
  const faltaMap = new Map(((faltando ?? []) as { cliente_id: string; faltando: string[] }[]).map((row) => [row.cliente_id, row.faltando]));
  let leadsNovos = 0;
  if (can(session.profile, "leads.view")) {
    const { count } = await db.from("leads").select("id", { count: "exact", head: true }).eq("responsavel_id", me).eq("status", "novo");
    leadsNovos = count ?? 0;
  }
  let pontoHoje: unknown[] = [];
  if (can(session.profile, "ponto.registrar")) {
    const { data } = await db.from("ponto_marcacoes").select("id, tipo, registrado_em").eq("user_id", me).gte("registrado_em", `${hoje}T00:00:00-03:00`).order("registrado_em");
    pontoHoje = data ?? [];
  }
  const termoV = (termo?.valor ?? {}) as { versao?: string; texto?: string };

  // Ficha resumida de cada cliente da carteira: processos (o RLS esconde os status restritos) e o que falta entregar
  const cliIds = (carteira ?? []).map((c) => c.id);
  const casos: { id: string; cliente_id: string; tipo: string; status: string; setor: string | null; recebido_em: string | null; encaminhamento_obs: string | null; encaminhado_em: string | null }[] = [];
  const docs: { cliente_id: string; categoria: string; analise_status: string | null; marcado_enviado: boolean }[] = [];
  for (let i = 0; i < cliIds.length; i += 300) {
    const lote = cliIds.slice(i, i + 300);
    const [{ data: cs }, { data: ds }] = await Promise.all([
      db.from("cliente_casos").select("id, cliente_id, tipo, status, setor, recebido_em, encaminhamento_obs, encaminhado_em").in("cliente_id", lote).not("status", "eq", "arquivo_morto"),
      db.from("documentos").select("cliente_id, categoria, analise_status, marcado_enviado").in("cliente_id", lote).is("excluido_em", null),
    ]);
    casos.push(...((cs ?? []) as typeof casos));
    docs.push(...((ds ?? []) as typeof docs));
  }
  const tiposDoc = ((tipos ?? []) as { categoria: string; nome: string; obrigatorio: boolean; aplica_pf: boolean; escopo: string | null; tipos_acao: string[] | null; destinos: string[] | null }[])
    // o app é do requerimento no INSS: documentos só da ação judicial (ex.: decisão de indeferimento) ficam de fora
    .filter((t) => !t.destinos?.length || t.destinos.includes("inss"));
  const faltandoDe = (clienteId: string, tiposAcao: string[]) => {
    const entregues = new Set(docs.filter((d) => d.cliente_id === clienteId && (d.marcado_enviado || d.analise_status !== "recusado")).map((d) => d.categoria));
    return tiposDoc
      .filter((t) => t.obrigatorio && t.aplica_pf !== false && (t.escopo !== "processo" || !t.tipos_acao?.length || t.tipos_acao.some((x) => tiposAcao.includes(x))))
      .filter((t) => !entregues.has(t.categoria))
      .map((t) => t.nome);
  };
  const { data: assessoresAtivos } = can(session.profile, "clientes.write")
    ? await db.from("assessores").select("id, nome").eq("ativo", true).order("nome")
    : { data: [] };

  return NextResponse.json(
    {
      gerado_em: new Date().toISOString(),
      usuario: { id: me, nome: session.profile.full_name },
      empresa: { id: session.empresa.id, nome: session.empresa.nome },
      pode: {
        cadastrar: can(session.profile, "clientes.write"),
        rotas: can(session.profile, "rotas.executar"),
        despesas: can(session.profile, "despesas.lancar"),
        ponto: can(session.profile, "ponto.registrar"),
        leads: can(session.profile, "leads.view"),
      },
      parametros,
      termo_lgpd: {
        versao: termoV.versao ?? "1.0",
        texto: termoV.texto ?? `Autorizo ${session.empresa.nome} a tratar meus dados pessoais (nome, contato, documentos e localização do atendimento) para cadastro, análise de crédito/proposta e contato comercial, conforme a Lei 13.709/2018 (LGPD). Posso pedir acesso, correção ou exclusão a qualquer momento.`,
      },
      rotas: (rotas ?? []).map((r) => ({
        ...r,
        ...extras(r, (paradas ?? []).filter((p) => p.rota_id === r.id)),
        paradas: (paradas ?? []).filter((p) => p.rota_id === r.id),
        checkins: (checkins ?? []).filter((c) => c.rota_id === r.id),
        corretores_nomes: ((r.corretores ?? []) as string[]).map((id) => (corretoresRows ?? []).find((c) => c.id === id)?.nome ?? "Corretor"),
        participantes: ((r.participantes ?? []) as string[]).map((id) => ({ id, nome: perfis.get(id)?.full_name ?? "Participante" })),
        checklists: (checklists ?? []).filter((k) => k.rota_id === r.id).map((k) => ({ momento: k.momento, km: k.km, avaria_descricao: k.avaria ? k.avaria_descricao : null })),
        assinaturas: (assinaturas ?? []).filter((a) => a.rota_id === r.id).map((a) => ({ nome: a.nome })),
      })),
      pendencias: (pend ?? []).map((c) => ({ ...c, faltando: faltaMap.get(c.id) ?? null })),
      // no aparelho só os 4 últimos dígitos do documento (minimização: basta para identificar o cliente)
      carteira: (carteira ?? []).map((c) => {
        const cs = casos.filter((k) => k.cliente_id === c.id).map((k) => ({ id: k.id, tipo: k.tipo, status: k.status, setor: k.setor, recebido_em: k.recebido_em, encaminhamento_obs: k.encaminhamento_obs, encaminhado_em: k.encaminhado_em }));
        return {
          id: c.id, nome: c.nome, documento: c.documento ? `•••${onlyDigits(c.documento).slice(-4)}` : null, cidade: c.cidade, status_cadastro: c.status_cadastro,
          // tipo de ação: dos processos visíveis ou, se o RLS os esconde (status restritos), o do cadastro do cliente
          telefone: c.telefone, casos: cs, faltando: faltandoDe(c.id, [...cs.map((k) => k.tipo), ...(c.tipo_acao ? [c.tipo_acao] : [])]),
        };
      }),
      documento_tipos: tiposDoc.filter((t) => t.aplica_pf !== false).map((t) => ({ categoria: t.categoria, nome: t.nome, obrigatorio: t.obrigatorio, escopo: t.escopo ?? "cadastro", tipos_acao: t.tipos_acao })),
      assessores: assessoresAtivos ?? [],
      meu_assessor_id: assIds[0] ?? null,
      contadores: { despesas_pendentes: despesas ?? 0, leads_novos: leadsNovos },
      ponto_hoje: pontoHoje,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
