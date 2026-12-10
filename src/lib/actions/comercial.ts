"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { TERMO_LGPD_VERSAO } from "@/app/(app)/clientes/fields";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { detectarTipoArquivo } from "@/lib/seguranca/arquivos";
import { sanitizeFileName } from "@/components/documentos/mime";
import { isValidCPF } from "@/lib/validators";
import { onlyDigits, todayISO } from "@/lib/format";
import { can } from "@/lib/rbac";
import { CASO_STATUS, SETORES_PROCESSO, TIPOS_ACAO, UFS } from "@/lib/constants";
import { dbError, formToObject, guard, isUuid, limitar, registrarAcesso, zodErrors, zs } from "./utils";
import type { ActionState } from "./types";

/**
 * Data de entrada do processo no escritório (cliente_casos.recebido_em). Pode ser retroativa: processos lançados
 * agora que já estavam no escritório há meses guardam a data real. Não pode ser futura nem anterior a 2000.
 */
const dataEntrada = () =>
  zs.date().refine((v) => !v || (v >= "2000-01-01" && v <= todayISO()), "Use uma data entre 2000 e hoje (não pode ser futura)");

const BUCKET = "documentos";
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
const MAX_ARQUIVOS = 10;
const EXT_MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg" };

interface Arquivo {
  nome: string;
  mime: string;
  bytes: Uint8Array;
}

/** Lê os arquivos do formulário e aceita só PDF e JPEG de verdade (confere o conteúdo, não só a extensão). */
async function lerArquivos(formData: FormData, campo: string, rotulo: string): Promise<Arquivo[] | { error: string; campo: string }> {
  const files = formData.getAll(campo).filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_ARQUIVOS) return { error: `Envie no máximo ${MAX_ARQUIVOS} arquivos em ${rotulo}.`, campo };
  const out: Arquivo[] = [];
  for (const f of files) {
    const ext = (f.name.split(".").pop() ?? "").toLowerCase();
    const mime = f.type === "image/jpg" ? "image/jpeg" : f.type || EXT_MIME[ext] || "";
    if (!["application/pdf", "image/jpeg"].includes(mime)) return { error: `${f.name}: envie só PDF ou JPEG.`, campo };
    if (f.size > MAX_BYTES) return { error: `${f.name}: o arquivo deve ter até 3 MB neste cadastro. Arquivos maiores podem ser enviados na ficha do cliente.`, campo };
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!detectarTipoArquivo(bytes, mime)) return { error: `${f.name}: o conteúdo não confere com o tipo. Envio bloqueado por segurança.`, campo };
    out.push({ nome: f.name.slice(0, 255), mime, bytes });
  }
  return out;
}

// ------------------------------------------------------------------ cadastro do cliente pelo comercial
const TIPOS = TIPOS_ACAO.map((t) => t.value) as [string, ...string[]];
const UF_LIST = UFS.map((u) => u.value) as [string, ...string[]];

const clienteComercialSchema = z
  .object({
    nome: zs.required("Nome completo", 200),
    documento: zs.required("CPF", 14),
    telefone: zs.required("Telefone", 20),
    telefone_recado: zs.text(20),
    email: zs.text(160).refine((v) => !v || z.string().email().safeParse(v).success, "E-mail inválido"),
    senha_gov: zs.text(100),
    tipo_acao: zs.enumOf(TIPOS, "Selecione o tipo de ação"),
    cep: zs.text(10),
    endereco: zs.text(200),
    numero: zs.text(20),
    complemento: zs.text(100),
    bairro: zs.text(100),
    cidade: zs.required("Cidade", 100),
    uf: zs.enumOf(UF_LIST, "Selecione a UF"),
    ponto_referencia: zs.text(200),
    assessor_id: zs.uuid(),
    recebido_em: dataEntrada(),
    lgpd_consentimento: zs.bool(),
    // o formulário envia os anexos direto ao Storage depois do cadastro (até 20 MB cada); aqui só a marcação
    vai_documentos: zs.bool(),
    vai_contrato: zs.bool(),
  })
  .superRefine((v, ctx) => {
    if (!isValidCPF(v.documento)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["documento"], message: "CPF inválido" });
    if (v.cep && onlyDigits(v.cep).length !== 8) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cep"], message: "CEP com 8 dígitos" });
    if (onlyDigits(v.telefone).length < 10) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["telefone"], message: "Telefone com DDD" });
    if (v.telefone_recado && onlyDigits(v.telefone_recado).length < 10) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["telefone_recado"], message: "Telefone com DDD" });
  });

/**
 * Cadastro enxuto do comercial: dados do cliente, senha gov (guardada cifrada), tipo de ação, documentos
 * (PDF/JPEG) e contrato assinado. Abre também o processo do cliente, em análise.
 */
export async function cadastrarClienteComercial(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  const parsed = clienteComercialSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  if (!v.lgpd_consentimento) return { error: "Registre o consentimento do titular para o tratamento dos dados.", fieldErrors: { lgpd_consentimento: "Obrigatório" } };

  const documentos = await lerArquivos(formData, "documentos", "Documentos");
  if ("error" in documentos) return { error: documentos.error, fieldErrors: { [documentos.campo]: documentos.error } };
  const contrato = await lerArquivos(formData, "contrato", "Contrato assinado");
  if ("error" in contrato) return { error: contrato.error, fieldErrors: { [contrato.campo]: contrato.error } };
  if ([...documentos, ...contrato].reduce((total, arquivo) => total + arquivo.bytes.byteLength, 0) > MAX_TOTAL_BYTES) {
    return { error: "Os anexos deste cadastro devem somar no máximo 3 MB. Cadastre o cliente e envie os arquivos maiores pela ficha.", fieldErrors: { documentos: "Total acima de 3 MB" } };
  }
  const temArquivosServidor = documentos.length + contrato.length > 0;
  if (temArquivosServidor && !hasServiceRole()) return { error: "Armazenamento de arquivos indisponível no momento. Cadastre sem anexos e envie depois." };
  const temArquivos = temArquivosServidor || v.vai_documentos || v.vai_contrato;
  const temContrato = contrato.length > 0 || v.vai_contrato;

  const supabase = await createClient();
  let assessorNome: string | null = null;
  if (v.assessor_id) {
    const { data: a } = await supabase.from("assessores").select("nome").eq("id", v.assessor_id).eq("ativo", true).maybeSingle();
    if (!a) return { error: "Assessor não encontrado.", fieldErrors: { assessor_id: "Assessor inválido" } };
    assessorNome = a.nome as string;
  }

  const { encrypt } = await import("@/lib/crypto");
  const h = await headers();
  const documento = onlyDigits(v.documento);
  const { data: row, error } = await supabase
    .from("clientes")
    .insert({
      tipo_pessoa: "PF",
      nome: v.nome,
      documento,
      telefone: onlyDigits(v.telefone),
      whatsapp: onlyDigits(v.telefone),
      telefone_recado: v.telefone_recado ? onlyDigits(v.telefone_recado) : null,
      email: v.email,
      senha_gov_enc: v.senha_gov ? encrypt(v.senha_gov) : null,
      tipo_acao: v.tipo_acao,
      cep: v.cep ? onlyDigits(v.cep) : null,
      endereco: v.endereco,
      numero: v.numero,
      complemento: v.complemento,
      bairro: v.bairro,
      cidade: v.cidade,
      uf: v.uf,
      ponto_referencia: v.ponto_referencia,
      assessor_id: v.assessor_id,
      status: "ativo",
      consultor_id: g.session.userId,
      status_cadastro: temArquivos ? "pre_cadastro" : "pendente_documentacao",
      lgpd_consentimento_em: new Date().toISOString(),
      lgpd_termo_versao: TERMO_LGPD_VERSAO,
      lgpd_consentimento_origem: { usuario: g.session.userId, ip: (h.get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 64) || null, canal: "cadastro_comercial" },
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      // cliente já existe: se a pessoa enxerga a ficha, oferece abrir mais um processo para ele
      const { data: dup } = await supabase.rpc("verificar_documento_cliente", { p_documento: documento });
      const d = (dup ?? {}) as { acessivel?: boolean; cliente_id?: string; na_lixeira?: boolean };
      if (d.acessivel && d.cliente_id && !d.na_lixeira) {
        return { error: "Este CPF já está cadastrado. Para um novo benefício deste cliente, abra mais um processo na ficha dele.", fieldErrors: { documento: "CPF já cadastrado" }, id: d.cliente_id };
      }
      return { error: "Este CPF já está cadastrado em outra carteira. Peça à gestão para abrir o novo processo ou transferir o cliente.", fieldErrors: { documento: "CPF já cadastrado" } };
    }
    return dbError(error);
  }
  const clienteId = row.id as string;

  // Processo do cliente (tipo de ação), começa em análise; a data de entrada pode ser retroativa
  const hoje = v.recebido_em ?? todayISO();
  const { error: casoErr } = await supabase.from("cliente_casos").insert({
    cliente_id: clienteId,
    origem: "cadastro_comercial",
    tipo: v.tipo_acao,
    cidade: v.cidade,
    uf: v.uf,
    corretor: assessorNome ? assessorNome.toUpperCase().slice(0, 120) : null,
    contrato_assinado: temContrato,
    recebido_em: hoje,
    ano: Number(hoje.slice(0, 4)),
    status: "em_analise",
  });
  if (casoErr) console.error("[comercial] processo do cliente", casoErr.code, casoErr.message);

  // Anexos: guardados na pasta do cliente e registrados na central de documentos
  const falhas: string[] = [];
  if (temArquivosServidor) {
    const admin = createAdminClient();
    const pasta = `empresas/${g.session.empresa!.id}/clientes/${clienteId}`;
    for (const [categoria, lista] of [["documentos_pessoais", documentos], ["contrato_assinado", contrato]] as const) {
      for (const arq of lista) {
        const path = `${pasta}/${crypto.randomUUID()}-${sanitizeFileName(arq.nome)}`;
        const { error: upErr } = await admin.storage.from(BUCKET).upload(path, arq.bytes, { contentType: arq.mime, upsert: false });
        if (upErr) {
          falhas.push(arq.nome);
          continue;
        }
        const { error: docErr } = await supabase.from("documentos").insert({
          cliente_id: clienteId, nome: arq.nome, categoria, storage_path: path, mime_type: arq.mime, tamanho: arq.bytes.byteLength, enviado_por: g.session.userId,
        });
        if (docErr) {
          await admin.storage.from(BUCKET).remove([path]);
          falhas.push(arq.nome);
        }
      }
    }
  }

  revalidatePath("/clientes");
  revalidatePath("/consultor");
  revalidatePath("/administrativo/processos");
  const anexos = documentos.length + contrato.length - falhas.length;
  return {
    ok: true,
    id: clienteId,
    message: falhas.length
      ? `Cliente cadastrado, mas ${falhas.length} arquivo(s) não foram enviados: ${falhas.join(", ")}. Envie de novo na ficha do cliente.`
      : `Cliente cadastrado${anexos ? ` com ${anexos} anexo(s)` : ""}.`,
  };
}

const novoProcessoSchema = z.object({
  cliente_id: zs.uuid(),
  tipo: zs.enumOf(TIPOS, "Selecione o tipo de ação"),
  recebido_em: dataEntrada(),
  assessor_id: zs.uuid(),
  cidade: zs.text(100),
  uf: z.union([z.enum(UF_LIST), z.literal("")]).optional().transform((v) => v || null),
  contrato_assinado: zs.bool(),
  observacoes: zs.text(1000),
  mesmo_tipo: zs.bool(),
});

/**
 * Abre mais um processo (benefício) para um cliente já cadastrado: outro tipo de ação ou outro do mesmo tipo.
 * Se já houver processo ativo do mesmo tipo, pede a confirmação explícita (fica registrada no processo).
 */
export async function abrirProcessoCliente(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  const parsed = novoProcessoSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  if (!v.cliente_id) return { error: "Cliente inválido." };
  const supabase = await createClient();
  const { data: cliente } = await supabase.from("clientes").select("id, cidade, uf, assessor_id").eq("id", v.cliente_id).is("excluido_em", null).maybeSingle();
  if (!cliente) return { error: "Cliente não encontrado ou sem acesso." };

  const { data: mesmos } = await supabase.from("cliente_casos").select("id, status").eq("cliente_id", v.cliente_id).eq("tipo", v.tipo).not("status", "in", "(arquivo_morto,indeferido)");
  if ((mesmos ?? []).length && !v.mesmo_tipo) {
    return {
      error: `Este cliente já tem ${(mesmos ?? []).length} processo(s) ativo(s) de ${v.tipo}. Se for outro processo do mesmo tipo, marque a confirmação e salve de novo.`,
      fieldErrors: { mesmo_tipo: "Confirme que é outro processo do mesmo tipo" },
    };
  }

  const assessorId = v.assessor_id ?? (cliente.assessor_id as string | null);
  let corretor: string | null = null;
  if (assessorId) {
    const { data: a } = await supabase.from("assessores").select("nome").eq("id", assessorId).maybeSingle();
    if (!a && v.assessor_id) return { error: "Assessor não encontrado.", fieldErrors: { assessor_id: "Assessor inválido" } };
    corretor = a ? (a.nome as string).toUpperCase().slice(0, 120) : null;
  }
  const recebido = v.recebido_em ?? todayISO();
  const { data: row, error } = await supabase
    .from("cliente_casos")
    .insert({
      cliente_id: v.cliente_id,
      origem: "novo_processo",
      tipo: v.tipo,
      cidade: v.cidade ?? cliente.cidade,
      uf: v.uf ?? cliente.uf,
      corretor,
      contrato_assinado: v.contrato_assinado,
      recebido_em: recebido,
      ano: Number(recebido.slice(0, 4)),
      status: "em_analise",
      observacoes: v.observacoes,
      mesmo_tipo_confirmado: (mesmos ?? []).length > 0,
    })
    .select("id")
    .single();
  if (error) return dbError(error);
  await supabase.from("interacoes").insert({
    cliente_id: v.cliente_id, tipo: "sistema", autor_id: g.session.userId,
    descricao: `Novo processo aberto: ${v.tipo}${(mesmos ?? []).length ? " (outro do mesmo tipo)" : ""}, em análise.`,
  });
  revalidatePath(`/clientes/${v.cliente_id}`);
  revalidatePath("/administrativo/processos");
  revalidatePath("/administrativo");
  return { ok: true, id: row.id as string, message: `Processo de ${v.tipo} aberto. Ele entra na fila da análise.` };
}

/** Mostra a senha gov do cliente sob demanda (cada visualização fica registrada na auditoria). */
export async function verSenhaGov(clienteId: string): Promise<ActionState & { senha?: string }> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  if (!isUuid(clienteId)) return { error: "Cliente inválido." };
  const limite = await limitar("ver_senha_gov", 30, 3600);
  if (limite) return limite;
  const supabase = await createClient();
  const { data } = await supabase.from("clientes").select("senha_gov_enc").eq("id", clienteId).maybeSingle();
  if (!data?.senha_gov_enc) return { error: "Senha gov não cadastrada." };
  await registrarAcesso("VISUALIZACAO_SIGILOSA", "clientes", clienteId, { campo: "senha_gov" });
  const { decrypt } = await import("@/lib/crypto");
  return { ok: true, senha: decrypt(data.senha_gov_enc as string) };
}

// ------------------------------------------------------------------ status do processo
const STATUS = CASO_STATUS.map((s) => s.value) as [string, ...string[]];

export async function alterarStatusCaso(casoId: string, status: string, extra?: { protocolo_inss?: string | null; situacao_atual?: string | null }): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  if (!isUuid(casoId)) return { error: "Processo inválido." };
  const v = z.enum(STATUS).safeParse(status);
  if (!v.success) return { error: "Status inválido." };
  const ex = z.object({ protocolo_inss: zs.text(40), situacao_atual: zs.text(300) }).safeParse(extra ?? {});
  if (!ex.success) return { error: "Protocolo ou estado atual inválido." };
  const supabase = await createClient();
  const patch: Record<string, unknown> = { status: v.data };
  if (v.data === "habilitado") {
    const { data: atual } = await supabase.from("cliente_casos").select("protocolo_inss, situacao_atual").eq("id", casoId).maybeSingle();
    const protocolo = ex.data.protocolo_inss ?? atual?.protocolo_inss ?? null;
    const situacao = ex.data.situacao_atual ?? atual?.situacao_atual ?? null;
    if (!protocolo || !situacao) return { error: "Para habilitar, informe o número do protocolo do INSS e o estado atual do processo." };
    patch.protocolo_inss = protocolo;
    patch.situacao_atual = situacao;
  }
  const { data, error } = await supabase.from("cliente_casos").update(patch).eq("id", casoId).select("id, cliente_id");
  if (error) return error.code === "23514" && error.message ? { error: error.message } : dbError(error);
  // Ao mover para um status restrito sem permissão, a linha deixa de ser visível: confere se a alteração ocorreu
  if (!data?.length) {
    // A linha pode sair da visão de quem alterou (status restrito, ou a fila de habilitação): confere de novo
    const restrito = ["pendencia", "exigencia", "em_analise"].includes(v.data) && !can(g.session.profile, "processos.status_restritos");
    if (!restrito) {
      const { data: agora } = await supabase.from("cliente_casos").select("status").eq("id", casoId).maybeSingle();
      if (agora?.status !== v.data) return { error: "Processo não encontrado ou sem permissão." };
    }
  }
  revalidatePath("/administrativo/processos");
  revalidatePath("/dashboard");
  if (data?.[0]?.cliente_id) revalidatePath(`/clientes/${data[0].cliente_id}`);
  return { ok: true, message: "Status do processo atualizado." };
}

const encaminharSchema = z.object({
  caso_id: zs.requiredUuid("o processo"),
  setor: zs.enumOf(SETORES_PROCESSO.map((s) => s.value) as [string, ...string[]], "Escolha o setor"),
  status: zs.enumOf(STATUS, "Escolha o status"),
  destinatario_id: zs.uuid(),
  observacao: zs.required("O que precisa ser feito", 1000),
  protocolo_inss: zs.text(40),
  situacao_atual: zs.text(300),
});

/**
 * Encaminha o processo para outro setor (ou pessoa) com o status que ele leva e o que precisa ser feito.
 * O banco registra o envio (caso_encaminhamentos), avisa quem recebe e libera o cliente para o destinatário.
 */
export async function encaminharCaso(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  const parsed = encaminharSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  const setor = SETORES_PROCESSO.find((s) => s.value === v.setor)!;
  if (!setor.status.includes(v.status)) return { error: `O setor ${setor.label} não recebe esse status.`, fieldErrors: { status: "Status de outro setor" } };
  const limite = await limitar("encaminhar_caso", 120, 3600);
  if (limite) return limite;
  const supabase = await createClient();
  const { data: atual } = await supabase.from("cliente_casos").select("id, cliente_id, status, protocolo_inss, situacao_atual").eq("id", v.caso_id).maybeSingle();
  if (!atual) return { error: "Processo não encontrado ou sem permissão." };
  if (v.status === "habilitado") {
    const protocolo = v.protocolo_inss ?? atual.protocolo_inss ?? null;
    const situacao = v.situacao_atual ?? atual.situacao_atual ?? null;
    if (!protocolo || !situacao) {
      return { error: "Para marcar como habilitado, informe o protocolo do INSS e o estado atual.", fieldErrors: { ...(protocolo ? {} : { protocolo_inss: "Obrigatório" }), ...(situacao ? {} : { situacao_atual: "Obrigatório" }) } };
    }
  }
  // o banco confere que a pessoa enxerga e pode editar o processo agora, e permite mandá-lo para qualquer setor
  // (inclusive um status que ela não vê, como a habilitação devolvendo para Pendências)
  const { error } = await supabase.rpc("encaminhar_caso", {
    p_caso: v.caso_id, p_setor: v.setor, p_status: v.status, p_destinatario: v.destinatario_id, p_obs: v.observacao,
    p_protocolo: v.protocolo_inss, p_situacao: v.situacao_atual,
  });
  if (error) return ["22023", "42501", "23514", "P0001"].includes(error.code ?? "") && error.message ? { error: error.message } : dbError(error);
  revalidatePath("/administrativo/processos");
  revalidatePath("/administrativo/encaminhados");
  revalidatePath("/administrativo");
  revalidatePath(`/clientes/${atual.cliente_id}`);
  return { ok: true, message: `Processo encaminhado para ${setor.label}.` };
}

const casoSchema = z.object({
  id: zs.requiredUuid("o processo"),
  recebido_em: dataEntrada(),
  protocolo_inss: zs.text(40),
  situacao_atual: zs.text(300),
  observacoes: zs.text(4000),
  // prazos que alertam o setor (null limpa)
  pericia_em: zs.date(),
  avaliacao_em: zs.date(),
  prazo_em: zs.date(),
  prazo_motivo: zs.text(200),
  // correção de quem habilitou e quando (só a gestão: metas.ver_equipe)
  habilitado_em: zs.date().refine((v) => !v || (v >= "2000-01-01" && v <= todayISO()), "Data de habilitação inválida"),
  habilitado_por: zs.uuid(),
});

/** Edita a data de entrada no escritório (pode ser retroativa), protocolo do INSS, estado atual, observações e prazos do processo. */
export async function editarCaso(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  const parsed = casoSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const { id, recebido_em, habilitado_em, habilitado_por, ...resto } = parsed.data;
  // a data de entrada só muda quando informada (pode ser retroativa); o "ano" continua o da planilha de origem
  const dados: Record<string, unknown> = recebido_em ? { ...resto, recebido_em } : { ...resto };
  // quem habilitou e a data: a gestão corrige (conta nos relatórios da pessoa); os demais não mexem nisso
  if (can(g.session.profile, "metas.ver_equipe")) {
    if (habilitado_em) dados.habilitado_em = habilitado_em;
    if (formData.has("habilitado_por")) dados.habilitado_por = habilitado_por ?? null;
  }
  const supabase = await createClient();
  const { data: atual } = await supabase.from("cliente_casos").select("status").eq("id", id).maybeSingle();
  if (!atual) return { error: "Processo não encontrado ou sem permissão." };
  if (atual.status === "habilitado" && (!resto.protocolo_inss || !resto.situacao_atual)) {
    return { error: "Processo habilitado precisa do protocolo do INSS e do estado atual.", fieldErrors: { ...(resto.protocolo_inss ? {} : { protocolo_inss: "Obrigatório" }), ...(resto.situacao_atual ? {} : { situacao_atual: "Obrigatório" }) } };
  }
  const { data, error } = await supabase.from("cliente_casos").update(dados).eq("id", id).select("cliente_id").maybeSingle();
  if (error) return dbError(error);
  if (!data) return { error: "Processo não encontrado ou sem permissão." };
  revalidatePath("/administrativo/processos");
  revalidatePath(`/clientes/${data.cliente_id}`);
  return { ok: true, message: "Processo atualizado." };
}

// ------------------------------------------------------------------ assessores
const assessorSchema = z
  .object({
    id: zs.uuid(),
    nome: zs.required("Nome completo", 200),
    cpf: zs.text(14),
    telefone: zs.text(20),
    categoria: zs.enumOf(["consultor", "corretor", "diretoria", "administrativo"], "Escolha a categoria"),
    apelidos: zs.text(300),
    email: zs.text(160).refine((v) => !v || z.string().email().safeParse(v).success, "E-mail inválido"),
    acordo_comercial: zs.enumOf(["sim", "nao"], "Informe se tem acordo comercial"),
    ativo: zs.bool(),
    observacoes: zs.text(2000),
    user_id: zs.uuid(),
  })
  .superRefine((v, ctx) => {
    // no cadastro novo CPF e telefone são obrigatórios; na edição de registros antigos podem ser completados depois
    if (!v.id && !v.cpf) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cpf"], message: "CPF é obrigatório" });
    if (!v.id && !v.telefone) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["telefone"], message: "Telefone é obrigatório" });
    if (v.cpf && !isValidCPF(v.cpf)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cpf"], message: "CPF inválido" });
    if (v.telefone && onlyDigits(v.telefone).length < 10) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["telefone"], message: "Telefone com DDD" });
  });

export async function salvarAssessor(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("consultores.manage");
  if ("denied" in g) return g.denied;
  const form = formToObject(formData);
  const parsed = assessorSchema.safeParse({ ...form, ativo: form.id ? form.ativo : "on" });
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  const comprovante = await lerArquivos(formData, "comprovante", "Comprovante de residência");
  if ("error" in comprovante) return { error: comprovante.error, fieldErrors: { comprovante: comprovante.error } };
  if (comprovante.length > 1) return { error: "Envie um único comprovante.", fieldErrors: { comprovante: "Um arquivo" } };
  if (comprovante.length && !hasServiceRole()) return { error: "Armazenamento de arquivos indisponível no momento." };

  const supabase = await createClient();
  const dados = {
    nome: v.nome,
    cpf: v.cpf ? onlyDigits(v.cpf) : null,
    telefone: v.telefone ? onlyDigits(v.telefone) : null,
    categoria: v.categoria,
    apelidos: (v.apelidos ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10),
    email: v.email,
    acordo_comercial: v.acordo_comercial === "sim",
    ativo: v.ativo,
    observacoes: v.observacoes,
    user_id: v.user_id ?? null,
  };
  const res = v.id
    ? await supabase.from("assessores").update(dados).eq("id", v.id).select("id, comprovante_path").maybeSingle()
    : await supabase.from("assessores").insert(dados).select("id, comprovante_path").single();
  if (res.error) return res.error.code === "23505" ? { error: "Já existe um assessor com este CPF.", fieldErrors: { cpf: "CPF já cadastrado" } } : dbError(res.error);
  if (!res.data) return { error: "Assessor não encontrado." };
  const id = res.data.id as string;

  let aviso = "";
  if (comprovante.length) {
    const arq = comprovante[0];
    const admin = createAdminClient();
    const path = `empresas/${g.session.empresa!.id}/assessores/${id}/${crypto.randomUUID()}.${arq.mime === "application/pdf" ? "pdf" : "jpg"}`;
    const { error: upErr } = await admin.storage.from(BUCKET).upload(path, arq.bytes, { contentType: arq.mime, upsert: false });
    if (upErr) aviso = " O comprovante não foi enviado; tente de novo.";
    else {
      const { error: e2 } = await supabase.from("assessores").update({ comprovante_path: path, comprovante_mime: arq.mime }).eq("id", id);
      if (e2) {
        await admin.storage.from(BUCKET).remove([path]);
        aviso = " O comprovante não foi salvo; tente de novo.";
      } else if (res.data.comprovante_path) await admin.storage.from(BUCKET).remove([res.data.comprovante_path as string]);
    }
  }
  revalidatePath("/assessores");
  return { ok: true, message: `${v.id ? "Assessor atualizado." : "Assessor cadastrado."}${aviso}`, id };
}

/** Link temporário (60 s) do comprovante de residência do assessor. */
export async function urlComprovanteAssessor(id: string): Promise<ActionState & { url?: string }> {
  const g = await guard("consultores.manage");
  if ("denied" in g) return g.denied;
  if (!isUuid(id)) return { error: "Assessor inválido." };
  const supabase = await createClient();
  const { data } = await supabase.from("assessores").select("comprovante_path").eq("id", id).maybeSingle();
  if (!data?.comprovante_path) return { error: "Sem comprovante cadastrado." };
  const { data: s, error } = await supabase.storage.from(BUCKET).createSignedUrl(data.comprovante_path as string, 60);
  if (error || !s) return { error: "Não foi possível abrir o arquivo." };
  await registrarAcesso("DOWNLOAD", "assessores", id, { campo: "comprovante_residencia" });
  return { ok: true, url: s.signedUrl };
}

export async function excluirAssessor(id: string): Promise<ActionState> {
  const g = await guard("consultores.manage");
  if ("denied" in g) return g.denied;
  if (!isUuid(id)) return { error: "Assessor inválido." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("assessores").delete().eq("id", id).select("comprovante_path");
  if (error) return dbError(error);
  if (!data?.length) return { error: "Assessor não encontrado ou sem permissão." };
  if (data[0].comprovante_path && hasServiceRole()) await createAdminClient().storage.from(BUCKET).remove([data[0].comprovante_path as string]);
  revalidatePath("/assessores");
  return { ok: true, message: "Assessor excluído. Os clientes dele ficam sem assessor." };
}

// ------------------------------------------------------------------ prazo da exigência
/** Prorroga uma única vez o prazo da exigência (+7 dias; o banco calcula e impede a segunda prorrogação). */
export async function prorrogarExigencia(casoId: string): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  if (!isUuid(casoId)) return { error: "Processo inválido." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cliente_casos")
    .update({ exigencia_prorrogada: true })
    .eq("id", casoId)
    .eq("status", "exigencia")
    .eq("exigencia_prorrogada", false)
    .select("cliente_id, exigencia_prazo");
  if (error) return dbError(error);
  if (!data?.length) return { error: "Esta exigência já foi prorrogada ou não está mais em aberto." };
  revalidatePath("/dashboard");
  revalidatePath("/administrativo/processos");
  revalidatePath(`/clientes/${data[0].cliente_id}`);
  const [a, m, d] = String(data[0].exigencia_prazo).split("-");
  return { ok: true, message: `Prazo prorrogado para ${d}/${m}/${a}.` };
}

const cumprirSchema = z.object({
  caso_id: zs.requiredUuid("o processo"),
  tipo: z.enum(["pendencia", "exigencia"], { error: "Tipo inválido" }),
  destino: z.enum(["analise", "habilitacao"], { error: "Escolha para onde o processo vai" }),
  destinatario_id: zs.uuid(),
  observacao: zs.text(800),
});

/**
 * "Pendência cumprida" / "Exigência cumprida": grava a data e quem cumpriu e envia o processo para análise ou habilitação
 * (RPC `cumprir_caso`, que avisa o setor ou a pessoa escolhida). Conta nos indicadores de quem cumpriu.
 */
export async function cumprirCaso(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  if (!can(g.session.profile, "processos.status_restritos")) return { error: "Você não tem acesso a pendências e exigências." };
  const parsed = cumprirSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { data: caso } = await supabase.from("cliente_casos").select("cliente_id").eq("id", v.caso_id).maybeSingle();
  const { error } = await supabase.rpc("cumprir_caso", { p_caso: v.caso_id, p_tipo: v.tipo, p_destino: v.destino, p_destinatario: v.destinatario_id ?? null, p_obs: v.observacao ?? null });
  if (error) return ["22023", "42501", "23514", "P0001"].includes(error.code ?? "") && error.message ? { error: error.message } : dbError(error);
  revalidatePath("/administrativo/processos");
  revalidatePath("/administrativo/encaminhados");
  revalidatePath("/administrativo/prazos");
  revalidatePath("/administrativo");
  if (caso?.cliente_id) revalidatePath(`/clientes/${caso.cliente_id}`);
  const oque = v.tipo === "pendencia" ? "Pendência cumprida" : "Exigência cumprida";
  return { ok: true, message: `${oque}. Processo enviado para ${v.destino === "analise" ? "análise" : "habilitação"}.` };
}

const concederSchema = z.object({
  caso_id: zs.requiredUuid("o processo"),
  concedido_em: zs.date().refine((d) => !d || (d >= "2000-01-01" && d <= todayISO()), "Data inválida"),
  observacao: zs.text(300),
});

/** "Processo concedido": status Concedido (deferido), data e quem lançou; o processo vai para o setor Arquivo. */
export async function concederCaso(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard("clientes.write");
  if ("denied" in g) return g.denied;
  const parsed = concederSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  const supabase = await createClient();
  const { data: caso } = await supabase.from("cliente_casos").select("cliente_id").eq("id", v.caso_id).maybeSingle();
  const { error } = await supabase.rpc("conceder_caso", { p_caso: v.caso_id, p_data: v.concedido_em ?? null, p_obs: v.observacao ?? null });
  if (error) return ["22023", "42501", "23514", "P0001"].includes(error.code ?? "") && error.message ? { error: error.message } : dbError(error);
  revalidatePath("/administrativo/processos");
  revalidatePath("/administrativo");
  revalidatePath("/dashboard");
  if (caso?.cliente_id) revalidatePath(`/clientes/${caso.cliente_id}`);
  return { ok: true, message: "Processo concedido e enviado para o arquivo." };
}

const editarEncSchema = z.object({
  encaminhamento_id: zs.uuid(),
  caso_id: zs.uuid(),
  observacao: zs.required("O que precisa ser feito", 1000),
});

/** Corrige o texto de um encaminhamento (só quem escreveu; o último envio também atualiza o texto do processo). */
export async function editarEncaminhamento(_: ActionState, formData: FormData): Promise<ActionState> {
  const g = await guard();
  if ("denied" in g) return g.denied;
  const parsed = editarEncSchema.safeParse(formToObject(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const v = parsed.data;
  if (!v.encaminhamento_id && !v.caso_id) return { error: "Encaminhamento inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("editar_encaminhamento", { p_encaminhamento: v.encaminhamento_id ?? null, p_caso: v.caso_id ?? null, p_obs: v.observacao });
  if (error) return ["22023", "42501"].includes(error.code ?? "") && error.message ? { error: error.message } : dbError(error);
  revalidatePath("/administrativo/encaminhados");
  revalidatePath("/administrativo/processos");
  revalidatePath("/clientes/[id]", "page");
  return { ok: true, message: "Texto do encaminhamento atualizado." };
}
