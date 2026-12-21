import { LinhaDoTempoButton } from "@/components/processos/linha-do-tempo-button";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Mail, MapPin, MessageCircle, Phone, Landmark, ShieldCheck, KanbanSquare, CalendarDays, ListChecks, Plus, Briefcase, Cake, Wallet, Scale, FileJson, FolderOpen, UserX } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { consultorOptions, getProfileMap } from "@/lib/data";
import { CADASTRO_STATUS, CASO_PENDENCIAS, CASO_STATUS, PROCESSO_AREAS, PROCESSO_FASES, PROCESSO_STATUS, APOLICE_STATUS, COTA_STATUS, ETAPAS, EVENTO_TIPOS, INTERACAO_TIPOS, ORIGENS, RAMOS_SEGURO, CATEGORIAS_CONSORCIO, TAREFA_STATUS, PRIORIDADES, TIPOS_ACAO } from "@/lib/constants";
import { brl, date, dateTime, maskDocumento, maskPhone, onlyDigits, relative, tagAlerta, tagLabel, whatsappLink } from "@/lib/format";
import type { AgendaEvento, Cliente, ConsorcioCota, Interacao, Oportunidade, SeguroApolice, Tarefa } from "@/lib/types";
import { addInteracao, deleteCliente, deleteInteracao, updateCliente } from "@/lib/actions/clientes";
import { Avatar } from "@/components/ui/avatar";
import { Badge, StatusBadge, optionLabel } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { DrivePastaButton } from "@/components/documentos/drive-pasta-button";
import { getDriveEscritorioStatus } from "@/components/documentos/google-status";
import { anonimizarCliente } from "@/lib/actions/lgpd";
import { FormDrawerButton } from "@/components/ui/form-drawer";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { DocumentosPanel } from "@/components/documentos/documentos-panel";
import { clienteFields } from "../fields";
import { CicloCard } from "@/components/clientes/ciclo-card";
import { ObservacoesCard } from "@/components/clientes/observacoes-card";
import { RevelarSenhaGov } from "@/components/clientes/revelar-senha-gov";
import { StatusCasoSelect } from "@/components/clientes/status-caso-select";
import { ExigenciaPrazo } from "@/components/processos/exigencia-prazo";
import { casoFields } from "@/components/processos/caso-fields";
import { abrirProcessoCliente, editarCaso } from "@/lib/actions/comercial";
import { novoProcessoFields } from "@/components/processos/novo-processo-fields";
import { EncaminharButton } from "@/components/processos/encaminhar-button";
import { ConcluirCasoButtons } from "@/components/processos/concluir-caso-buttons";
import { HistoricoEncaminhamentos, type Encaminhamento } from "@/components/processos/historico-encaminhamentos";
import { pessoasEquipe, pessoasPorSetor } from "@/lib/setores";
import { DossieButton } from "@/components/dossie/dossie-button";

export const metadata: Metadata = { title: "Cliente" };

export default async function ClientePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; novo_processo?: string }> }) {
  const { profile, empresa, userId } = await requirePermission("clientes.view");
  const { id } = await params;
  const { tab = "geral", novo_processo } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();

  const { data: clienteRow } = await supabase.from("clientes").select("*").eq("id", id).maybeSingle<Cliente>();
  if (!clienteRow) notFound();
  // a senha gov (cifrada) nunca vai para o navegador; só se sabe se existe
  const { senha_gov_enc, ...cliente } = clienteRow;
  const temSenhaGov = !!senha_gov_enc;

  const [{ data: interacoes }, { data: oportunidades }, { data: cotas }, { data: apolices }, { data: eventos }, { data: tarefas }, { count: docCount }] = await Promise.all([
    supabase.from("interacoes").select("*").eq("cliente_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.from("oportunidades").select("*").eq("cliente_id", id).order("created_at", { ascending: false }),
    supabase.from("consorcio_cotas").select("*").eq("cliente_id", id).order("created_at", { ascending: false }),
    supabase.from("seguro_apolices").select("*").eq("cliente_id", id).order("fim_vigencia", { ascending: false }),
    supabase.from("agenda_eventos").select("*").eq("cliente_id", id).order("inicio", { ascending: false }).limit(50),
    supabase.from("tarefas").select("*").eq("cliente_id", id).order("vencimento", { ascending: true }).limit(50),
    supabase.from("documentos").select("id", { count: "exact", head: true }).eq("cliente_id", id),
  ]);
  const { data: casosData } = await supabase.from("cliente_casos").select("id, ano, item, tipo, corretor, recebido_em, habilitado_em, habilitado_por, pericia_em, avaliacao_em, prazo_em, prazo_motivo, status, setor, pendencia, exigencia_cumprida, exigencia_prazo, exigencia_prorrogada, protocolo_inss, situacao_atual, situacao_planilha, observacoes, contrato_assinado, procuracao_assinada").eq("cliente_id", id).order("recebido_em", { ascending: false, nullsFirst: false });
  const casos = casosData ?? [];
  // "Cliente desde": o cadastro ou a entrada mais antiga de um processo no escritório (datas retroativas)
  const clienteDesde = [new Date(cliente.created_at).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }), ...casos.map((c) => c.recebido_em as string | null)]
    .filter((d): d is string => !!d).sort()[0];
  const [{ data: encData }, pessoas] = await Promise.all([
    casos.length ? supabase.from("caso_encaminhamentos").select("id, caso_id, de_setor, para_setor, de_status, para_status, destinatario_id, observacao, por, em, editado_em").eq("cliente_id", id).order("em", { ascending: false }).limit(200) : Promise.resolve({ data: [] }),
    can(profile, "clientes.write") ? pessoasPorSetor(empresa?.id) : Promise.resolve({}),
  ]);
  const encPorCaso = new Map<string, Encaminhamento[]>();
  for (const e of (encData ?? []) as Encaminhamento[]) encPorCaso.set(e.caso_id, [...(encPorCaso.get(e.caso_id) ?? []), e]);
  const canProcessos = can(profile, "processos.view");
  const { data: processosData } = canProcessos
    ? await supabase.from("processos").select("id, titulo, numero_cnj, area, fase, status, parte_contraria, updated_at").eq("cliente_id", id).order("updated_at", { ascending: false })
    : { data: [] };
  const procs = processosData ?? [];
  const [profiles, consultores, drive, { data: assessoresData }] = await Promise.all([
    getProfileMap(),
    consultorOptions(),
    getDriveEscritorioStatus(),
    supabase.from("assessores").select("id, nome, ativo").order("nome"),
  ]);
  const assessoresLista = assessoresData ?? [];
  const assessor = cliente.assessor_id ? assessoresLista.find((a) => a.id === cliente.assessor_id) : null;
  const assessorOptions = assessoresLista.filter((a) => a.ativo || a.id === cliente.assessor_id).map((a) => ({ value: a.id as string, label: a.nome as string }));
  const consultor = cliente.consultor_id ? profiles.get(cliente.consultor_id) : null;
  const canWrite = can(profile, "clientes.write");
  // a gestão pode corrigir quem habilitou e quando (conta nos relatórios da pessoa)
  const camposCaso = casoFields(can(profile, "metas.ver_equipe") ? await pessoasEquipe() : undefined);
  const canTransfer = can(profile, "clientes.transfer");
  const ops = (oportunidades ?? []) as Oportunidade[];
  const cts = (cotas ?? []) as ConsorcioCota[];
  const aps = (apolices ?? []) as SeguroApolice[];
  const evs = (eventos ?? []) as AgendaEvento[];
  const tfs = (tarefas ?? []) as Tarefa[];
  const hist = (interacoes ?? []) as Interacao[];
  const wa = whatsappLink(cliente.whatsapp || cliente.telefone, `Olá ${cliente.nome.split(" ")[0]}, tudo bem? Aqui é da EASY Consórcio & Seguros.`);

  const totalCredito = cts.filter((c) => c.status !== "cancelada").reduce((a, c) => a + Number(c.valor_credito), 0);
  const totalPremio = aps.filter((a) => a.status === "vigente").reduce((a, c) => a + Number(c.premio_total), 0);

  return (
    <>
      <Link href="/clientes" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft className="h-4 w-4" /> Clientes</Link>

      <Card className="mb-6 overflow-hidden">
        <div className="brand-gradient h-20" />
        <div className="px-6 pb-5">
          {/* linha 1: foto sobre a faixa e ações à direita (abaixo da faixa, sem sobrepor o nome) */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <Avatar name={cliente.nome} size={84} className="-mt-10 shrink-0 ring-4 ring-surface" />
            <div className="flex flex-wrap items-center justify-end gap-2 pt-3">
              {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-px hover:bg-emerald-700"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
              {(cliente.whatsapp || cliente.telefone) && <a href={`tel:${onlyDigits(cliente.whatsapp || cliente.telefone)}`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface-2" aria-label="Ligar" title="Ligar"><Phone className="h-4 w-4" /></a>}
              {cliente.email && <a href={`mailto:${cliente.email}`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface-2" aria-label="E-mail" title="E-mail"><Mail className="h-4 w-4" /></a>}
              {canWrite && <FormDrawerButton action={updateCliente} fields={clienteFields(consultores, canTransfer, false, assessorOptions)} values={{ ...cliente, tags: cliente.tags.join(", ") }} hidden={{ id }} title="Editar cliente" label="Editar" icon="edit" variant="secondary" />}
              {drive.ativo && <DrivePastaButton tipo="cliente" id={id} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-2 hover:no-underline dark:text-fg" />}
              {can(profile, "lgpd.exportar") && (
                <a href={`/api/lgpd/cliente/${id}`} download className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface-2" title="Relatório de dados pessoais do titular (LGPD, art. 18)">
                  <FileJson className="h-4 w-4" /> Dados LGPD
                </a>
              )}
              {can(profile, "lgpd.anonimizar") && (
                <ConfirmAction
                  action={anonimizarCliente}
                  id={id}
                  title="Anonimizar dados pessoais do titular?"
                  message="Irreversível. Nome, CPF/CNPJ, contatos, endereço e observações serão apagados; atendimentos e anotações terão o conteúdo removido; arquivos do armazenamento serão excluídos. Bloqueado se houver processo ativo ou contrato vigente. Use apenas para atender pedido do titular sem dever legal de guarda."
                  confirmLabel="Anonimizar"
                  label="Anonimizar dados (LGPD)"
                  icon={<UserX className="h-4 w-4" />}
                  variant="secondary"
                />
              )}
              {can(profile, "clientes.delete") && <ConfirmAction action={deleteCliente} id={id} title="Excluir cliente?" label="Excluir cliente" message="O cliente vai para a lixeira (o administrador pode restaurar). O histórico é preservado." redirectTo="/clientes" variant="secondary" />}
            </div>
          </div>
          {/* linha 2: nome, situação e dados principais */}
          <div className="mt-4 min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight">{cliente.nome}</h1>
              <StatusBadge options={CADASTRO_STATUS} value={cliente.status_cadastro} />
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
              {cliente.documento && <span>CPF/CNPJ: <b className="font-medium text-fg">{maskDocumento(cliente.documento)}</b></span>}
              {(cliente.whatsapp || cliente.telefone) && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{maskPhone(cliente.whatsapp || cliente.telefone)}</span>}
              {cliente.cidade && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{cliente.cidade}{cliente.uf ? `/${cliente.uf}` : ""}</span>}
              {cliente.telefone_recado && <span className="flex items-center gap-1">Recado: <b className="font-medium text-fg">{maskPhone(cliente.telefone_recado)}</b></span>}
              {cliente.tipo_acao && <span>Ação: <b className="font-medium text-fg">{optionLabel(TIPOS_ACAO, cliente.tipo_acao)}</b></span>}
              <span>Assessor: <b className="font-medium text-fg">{assessor?.nome ?? "—"}</b></span>
              <span>Responsável: <b className="font-medium text-fg">{consultor?.full_name ?? "—"}</b></span>
              {temSenhaGov && <span className="flex items-center gap-1.5">Senha gov: {canWrite ? <RevelarSenhaGov clienteId={id} /> : <b className="font-medium text-fg">cadastrada</b>}</span>}
            </div>
            {cliente.tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Etiquetas">
                {cliente.tags.map((t) => <Badge key={t} tone={tagAlerta(t) ? "amber" : "slate"}>{tagLabel(t)}</Badge>)}
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 border-t border-line sm:grid-cols-4">
          {[
            // processos de benefício (INSS) em andamento; os jurídicos ficam na aba Processos
            { label: "Processos em andamento", value: casos.filter((c) => !["arquivo_morto", "indeferido", "deferido"].includes(c.status)).length, icon: Scale },
            { label: "Documentos", value: docCount ?? 0, icon: FolderOpen },
            ...(totalCredito || totalPremio ? [{ label: "Consórcio / seguros", value: brl(totalCredito + totalPremio), icon: Landmark }] : [{ label: "Oportunidades abertas", value: ops.filter((o) => !["ganho", "perdido"].includes(o.etapa)).length, icon: KanbanSquare }]),
            { label: "Cliente desde", value: date(clienteDesde), icon: CalendarDays },
          ].map((k) => (
            <div key={k.label} className="flex items-center gap-3 border-line px-6 py-4 [&:not(:last-child)]:border-r">
              <k.icon className="h-5 w-5 text-accent-500" />
              <div><p className="text-xs text-muted">{k.label}</p><p className="font-semibold">{k.value}</p></div>
            </div>
          ))}
        </div>
      </Card>

      <LinkTabs
        base={`/clientes/${id}`}
        active={tab}
        tabs={[
          { key: "geral", label: "Visão geral" },
          ...(canProcessos ? [{ key: "processos", label: "Processos jurídicos", count: procs.length }] : []),
          { key: "negocios", label: "Negócios", count: ops.length + cts.length + aps.length },
          { key: "agenda", label: "Agenda e tarefas", count: evs.length + tfs.length },
          { key: "documentos", label: "Documentos", count: docCount ?? 0 },
        ]}
      />

      {tab === "geral" && <CicloCard cliente={cliente} profile={profile} consultores={consultores} nomes={profiles} />}

      {tab === "geral" && (
        <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
          <Card>
            <CardHeader title="Dados cadastrais" />
            <CardBody className="space-y-4 text-sm">
              {[
                ["Tipo", cliente.tipo_pessoa === "PF" ? "Pessoa física" : "Pessoa jurídica"],
                ["RG / IE", cliente.rg],
                ["Nascimento", cliente.data_nascimento ? date(cliente.data_nascimento) : null, Cake],
                ["E-mail", cliente.email, Mail],
                ["Telefone", maskPhone(cliente.telefone), Phone],
                ["WhatsApp", maskPhone(cliente.whatsapp), MessageCircle],
                ["Endereço", [cliente.endereco, cliente.numero, cliente.complemento, cliente.bairro, [cliente.cidade, cliente.uf].filter(Boolean).join("/")].filter(Boolean).join(", ") + (cliente.cep ? ` · CEP ${cliente.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}` : ""), MapPin],
                ["Ponto de referência", cliente.ponto_referencia, MapPin],
                ["Profissão", cliente.profissao, Briefcase],
                ["Renda / faturamento", cliente.renda_mensal ? brl(cliente.renda_mensal) : null, Wallet],
                ["Origem", optionLabel(ORIGENS, cliente.origem)],
              ].map(([label, value]) => (
                <div key={label as string} className="flex justify-between gap-4 border-b border-line pb-3 last:border-0 last:pb-0">
                  <span className="text-muted">{label as string}</span>
                  <span className="min-w-0 break-words text-right font-medium">{(value as string) || "—"}</span>
                </div>
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Linha do tempo"
              description="Contatos, anotações e eventos automáticos do sistema"
              action={<FormDrawerButton action={addInteracao} hidden={{ cliente_id: id }} fields={[{ name: "tipo", label: "Tipo de registro", type: "select", options: INTERACAO_TIPOS, emptyOption: false, required: true }, { name: "descricao", label: "Descrição", type: "textarea", rows: 6, required: true, placeholder: "O que foi conversado, próximos passos…" }]} values={{ tipo: "nota" }} title="Registrar contato" label="Registrar" size="sm" width="max-w-lg" />}
            />
            <CardBody>
              {hist.length === 0 ? (
                <EmptyState title="Sem registros ainda" description="Registre ligações, visitas e anotações para manter o histórico do cliente." />
              ) : (
                <ol className="relative space-y-5 border-l-2 border-line pl-6">
                  {hist.map((h) => (
                    <li key={h.id} className="relative">
                      <span className={`absolute -left-[31px] top-1 grid h-4 w-4 place-items-center rounded-full ring-4 ring-surface ${h.tipo === "sistema" ? "bg-brand-400" : "bg-accent-500"}`} />
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                            <Badge tone={h.tipo === "sistema" ? "brand" : "accent"}>{h.tipo === "sistema" ? "Sistema" : optionLabel(INTERACAO_TIPOS, h.tipo)}</Badge>
                            <span>{h.autor_id ? profiles.get(h.autor_id)?.full_name : ""}</span>
                            <span title={dateTime(h.created_at)}>· {relative(h.created_at)}</span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap text-sm">{h.descricao}</p>
                        </div>
                        {h.tipo !== "sistema" && (h.autor_id === profile.id || can(profile, "clientes.delete")) && <ConfirmAction action={deleteInteracao} id={h.id} title="Remover registro?" />}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {tab === "geral" && (casos.length > 0 || canWrite) && (
        <Card className="mt-6">
          <CardHeader
            icon={<FolderOpen className="h-4 w-4" />}
            title={`Processos do cliente (${casos.length})`}
            description="Benefícios em andamento e histórico. O mesmo cliente pode ter mais de um processo, de tipos diferentes ou do mesmo tipo."
            action={
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <FormDrawerButton
                    action={abrirProcessoCliente}
                    fields={novoProcessoFields(assessorOptions)}
                    values={{ tipo: cliente.tipo_acao ?? "", recebido_em: new Date().toISOString().slice(0, 10), assessor_id: cliente.assessor_id ?? "", cidade: cliente.cidade ?? "", uf: cliente.uf ?? "" }}
                    hidden={{ cliente_id: id }}
                    title="Novo processo para este cliente"
                    description={`${cliente.nome}. O processo começa em análise e entra na fila do setor.`}
                    label="Novo processo"
                    variant="accent"
                    size="sm"
                    width="max-w-lg"
                    defaultOpen={novo_processo === "1"}
                  />
                )}
                <Link href="/administrativo/processos" className="text-sm font-semibold text-brand-600 hover:underline dark:text-brand-300">Ver todos os processos</Link>
              </div>
            }
          />
          {casos.length === 0 && <p className="px-5 py-6 text-sm text-muted">Nenhum processo de benefício ainda. Use “Novo processo” para abrir o primeiro.</p>}
          {casos.length > 0 && <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Tipo</th><th>Assessor</th><th>Entrada</th><th>Habilitado</th><th>Perícia / avaliação / prazo</th><th>Situação</th></tr></thead>
              <tbody>
                {casos.map((c) => (
                  <tr key={c.id}>
                    <td className="font-medium">{c.tipo}<div className="text-xs font-normal text-muted">{c.ano ? `planilha ${c.ano}${c.item ? `, item ${c.item}` : ""}` : "manual"}</div></td>
                    <td className="text-sm">{c.corretor ?? "—"}</td>
                    <td className="whitespace-nowrap text-sm">{c.recebido_em ? date(c.recebido_em) : "—"}</td>
                    <td className="whitespace-nowrap text-sm">{c.habilitado_em ? date(c.habilitado_em) : "—"}{c.habilitado_por && <div className="text-xs text-muted">por {profiles.get(c.habilitado_por as string)?.full_name ?? "—"}</div>}</td>
                    <td className="whitespace-nowrap text-sm">{[c.pericia_em, c.avaliacao_em].filter(Boolean).map((x) => date(x as string)).join(" · ") || (c.prazo_em ? "" : "—")}{c.prazo_em && <div className="text-xs font-medium text-amber-700 dark:text-amber-300">Prazo {date(c.prazo_em as string)}{c.prazo_motivo ? ` · ${c.prazo_motivo}` : ""}</div>}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {canWrite && <EncaminharButton casoId={c.id} cliente={cliente.nome} tipo={c.tipo} status={c.status} setor={c.setor} pessoas={pessoas} protocolo={c.protocolo_inss} situacao={c.situacao_atual} compacto />}
                        {canWrite && <ConcluirCasoButtons casoId={c.id} cliente={cliente.nome} tipo={c.tipo} status={c.status} podeRestritos={can(profile, "processos.status_restritos")} pessoas={pessoas} />}
                        {canWrite ? <StatusCasoSelect casoId={c.id} status={c.status} podeRestritos={can(profile, "processos.status_restritos")} protocolo={c.protocolo_inss} situacao={c.situacao_atual} /> : <StatusBadge options={CASO_STATUS} value={c.status} />}
                        {canWrite && <FormDrawerButton action={editarCaso} fields={camposCaso} values={{ recebido_em: c.recebido_em, protocolo_inss: c.protocolo_inss, situacao_atual: c.situacao_atual, observacoes: c.observacoes, habilitado_em: c.habilitado_em, habilitado_por: c.habilitado_por, pericia_em: c.pericia_em, avaliacao_em: c.avaliacao_em, prazo_em: c.prazo_em, prazo_motivo: c.prazo_motivo }} hidden={{ id: c.id }} title="Editar processo" description={c.tipo} icon="edit" variant="ghost" size="icon" width="max-w-lg" />}
                        <DossieButton casoId={c.id} cliente={cliente.nome} tipo={c.tipo} compacto />
                        <LinhaDoTempoButton casoId={c.id} compacto />
                        {c.status === "exigencia" && <ExigenciaPrazo casoId={c.id} prazo={c.exigencia_prazo} prorrogada={c.exigencia_prorrogada} podeProrrogar={canWrite} />}
                        {c.pendencia && <Badge tone="amber">{optionLabel(CASO_PENDENCIAS, c.pendencia)}</Badge>}
                        {c.exigencia_cumprida && <Badge tone="green">exigência cumprida</Badge>}
                      </div>
                      {/* assinaturas: marcadas pelo cadastro, pela planilha ou pelo contrato/procuração anexado na aba Documentos */}
                      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                        <span className={c.contrato_assinado ? "text-emerald-700 dark:text-emerald-400" : c.contrato_assinado === false ? "text-red-600" : "text-muted"}>{c.contrato_assinado ? "✓ Contrato assinado" : c.contrato_assinado === false ? "✗ Falta o contrato" : "Contrato: não informado"}</span>
                        <span className={c.procuracao_assinada ? "text-emerald-700 dark:text-emerald-400" : c.procuracao_assinada === false ? "text-red-600" : "text-muted"}>{c.procuracao_assinada ? "✓ Procuração assinada" : c.procuracao_assinada === false ? "✗ Falta a procuração" : "Procuração: não informada"}</span>
                      </p>
                      {(c.protocolo_inss || c.situacao_atual) && <p className="mt-1 max-w-sm text-xs text-muted">{c.protocolo_inss ? `Protocolo ${c.protocolo_inss}` : ""}{c.protocolo_inss && c.situacao_atual ? " · " : ""}{c.situacao_atual ?? ""}</p>}
                      {c.observacoes && <p className="mt-1 max-w-sm text-xs text-muted">{c.observacoes}</p>}
                      <HistoricoEncaminhamentos meuId={userId} itens={encPorCaso.get(c.id) ?? []} nomes={Object.fromEntries([...profiles.entries()].map(([k, p]) => [k, p.full_name ?? ""]))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </Card>
      )}

      {tab === "geral" && cliente.observacoes && <ObservacoesCard texto={cliente.observacoes} />}

      {tab === "processos" && canProcessos && (
        <Card>
          <CardHeader
            title="Processos do cliente"
            icon={<Scale className="h-4 w-4" />}
            action={can(profile, "processos.write") && <LinkButton href={`/processos?novo=1&cliente_id=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" />Novo processo</LinkButton>}
          />
          {procs.length === 0 ? <EmptyState title="Nenhum processo vinculado" /> : (
            <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Processo</th><th>Área</th><th>Fase</th><th>Situação</th><th>Atualizado</th></tr></thead><tbody>
              {procs.map((pr) => <tr key={pr.id}><td><Link href={`/processos/${pr.id}`} className="font-medium hover:text-brand-600">{pr.titulo}</Link><div className="font-mono text-xs text-muted">{pr.numero_cnj ?? "sem número"}{pr.parte_contraria ? ` · × ${pr.parte_contraria}` : ""}</div></td><td className="text-sm">{optionLabel(PROCESSO_AREAS, pr.area)}</td><td><StatusBadge options={PROCESSO_FASES} value={pr.fase} /></td><td><StatusBadge options={PROCESSO_STATUS} value={pr.status} /></td><td className="text-xs text-muted">{date(pr.updated_at)}</td></tr>)}
            </tbody></table></div>
          )}
        </Card>
      )}

      {tab === "negocios" && (
        <div className="space-y-6">
          <Card>
            <CardHeader title="Oportunidades" icon={<KanbanSquare className="h-4 w-4" />} action={canWrite && <LinkButton href={`/oportunidades?novo=1&cliente_id=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" />Nova</LinkButton>} />
            {ops.length === 0 ? <EmptyState title="Nenhuma oportunidade" /> : (
              <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Título</th><th>Linha</th><th>Etapa</th><th>Valor</th><th>Previsão</th></tr></thead><tbody>
                {ops.map((o) => <tr key={o.id}><td className="font-medium"><Link href={`/oportunidades?abrir=${o.id}`}>{o.titulo}</Link></td><td>{o.linha === "consorcio" ? "Consórcio" : "Seguro"}</td><td><StatusBadge options={ETAPAS} value={o.etapa} /></td><td>{brl(o.valor)}</td><td>{date(o.previsao_fechamento)}</td></tr>)}
              </tbody></table></div>
            )}
          </Card>
          <Card>
            <CardHeader title="Consórcios" icon={<Landmark className="h-4 w-4" />} action={canWrite && <LinkButton href={`/consorcios?novo=1&cliente_id=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" />Nova cota</LinkButton>} />
            {cts.length === 0 ? <EmptyState title="Nenhuma cota de consórcio" /> : (
              <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Grupo / cota</th><th>Categoria</th><th>Crédito</th><th>Parcela</th><th>Status</th></tr></thead><tbody>
                {cts.map((c) => <tr key={c.id}><td className="font-medium"><Link href={`/consorcios/${c.id}`} className="hover:text-brand-600">{c.grupo ?? "—"} / {c.cota ?? "—"}</Link></td><td>{optionLabel(CATEGORIAS_CONSORCIO, c.categoria)}</td><td>{brl(c.valor_credito)}</td><td>{brl(c.parcela_valor)}</td><td><StatusBadge options={COTA_STATUS} value={c.status} /></td></tr>)}
              </tbody></table></div>
            )}
          </Card>
          <Card>
            <CardHeader title="Seguros" icon={<ShieldCheck className="h-4 w-4" />} action={canWrite && <LinkButton href={`/seguros?novo=1&cliente_id=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" />Novo seguro</LinkButton>} />
            {aps.length === 0 ? <EmptyState title="Nenhum seguro" /> : (
              <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Apólice</th><th>Ramo</th><th>Vigência</th><th>Prêmio</th><th>Status</th></tr></thead><tbody>
                {aps.map((a) => <tr key={a.id}><td className="font-medium"><Link href={`/seguros/${a.id}`} className="hover:text-brand-600">{a.numero_apolice ?? a.numero_proposta ?? "s/n"}</Link><div className="text-xs text-muted">{a.item_segurado}</div></td><td>{optionLabel(RAMOS_SEGURO, a.ramo)}</td><td className="text-xs">{date(a.inicio_vigencia)} → {date(a.fim_vigencia)}</td><td>{brl(a.premio_total)}</td><td><StatusBadge options={APOLICE_STATUS} value={a.status} /></td></tr>)}
              </tbody></table></div>
            )}
          </Card>
        </div>
      )}

      {tab === "agenda" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Compromissos" icon={<CalendarDays className="h-4 w-4" />} action={<LinkButton href={`/agenda?novo=1&cliente_id=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" />Agendar</LinkButton>} />
            {evs.length === 0 ? <EmptyState title="Nenhum compromisso" /> : (
              <ul className="divide-y divide-line">{evs.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-3"><div><p className="text-sm font-medium">{e.titulo}</p><p className="text-xs text-muted">{dateTime(e.inicio)}{e.local ? ` · ${e.local}` : ""}</p></div><StatusBadge options={EVENTO_TIPOS} value={e.tipo} /></li>)}</ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Tarefas" icon={<ListChecks className="h-4 w-4" />} action={<LinkButton href={`/tarefas?novo=1&cliente_id=${id}`} size="sm" variant="secondary"><Plus className="h-4 w-4" />Nova tarefa</LinkButton>} />
            {tfs.length === 0 ? <EmptyState title="Nenhuma tarefa" /> : (
              <ul className="divide-y divide-line">{tfs.map((t) => <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-3"><div><p className="text-sm font-medium">{t.titulo}</p><p className="text-xs text-muted">Vence {date(t.vencimento)}</p></div><div className="flex gap-1.5"><StatusBadge options={PRIORIDADES} value={t.prioridade} /><StatusBadge options={TAREFA_STATUS} value={t.status} /></div></li>)}</ul>
            )}
          </Card>
        </div>
      )}

      {tab === "documentos" && (
        <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-surface-2" />}>
          <DocumentosPanel clienteId={id} />
        </Suspense>
      )}
    </>
  );
}
