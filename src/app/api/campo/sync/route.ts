import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { protegerApi } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { can, type Permission } from "@/lib/rbac";
import { detectarTipoArquivo } from "@/lib/seguranca/arquivos";
import { isValidCPF } from "@/lib/validators";
import { onlyDigits } from "@/lib/format";
import { CHECKIN_RESULTADOS, DESPESA_TIPOS, TIPOS_ACAO } from "@/lib/constants";
import { MAX_DOC_BYTES, isAllowedMime } from "@/components/documentos/mime";
import { todayISO } from "@/lib/format";
import { encrypt } from "@/lib/crypto";
import { FOTOS_AVARIA, FOTOS_CHECKLIST, ITENS_CHECKLIST, type ChaveItem } from "@/lib/campo/checklist";

/**
 * Sincronização do app de campo (fila offline). Uma requisição por item, idempotente pelo UUID gerado no
 * aparelho. Antes de tudo confere o aparelho: revogado => 410 e o app apaga os dados locais.
 * Respostas: { status: "ok" | "duplicado" | "rejeitado", mensagem, dados } — "rejeitado" é definitivo
 * (sai da fila com o motivo); erro 5xx = tentar de novo depois.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_ARQUIVO = 3 * 1024 * 1024;
const UUID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const txt = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

const metaSchema = z.object({
  dispositivo: z.object({ id: UUID, nome: z.string().max(200), plataforma: z.string().max(120), versao: z.string().max(30), fila: z.number().int().min(0).max(100000) }),
  item: z.object({ id: UUID, tipo: z.string().max(30), payload: z.record(z.string(), z.unknown()) }).nullable(),
});

type Resposta = { status: "ok" | "duplicado" | "rejeitado"; mensagem: string; dados?: Record<string, unknown> };
const resp = (r: Resposta, http = 200) => NextResponse.json(r, { status: http });
const rejeitado = (mensagem: string) => resp({ status: "rejeitado", mensagem });

type Db = Awaited<ReturnType<typeof createClient>>;

async function arquivoValido(f: FormDataEntryValue | null, tipos: string[]): Promise<{ bytes: Uint8Array; mime: string } | string | null> {
  if (!f || typeof f === "string") return null;
  if (f.size > MAX_ARQUIVO) return "Arquivo maior que 3 MB.";
  const mime = f.type;
  if (!tipos.includes(mime)) return "Tipo de arquivo não permitido.";
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (!detectarTipoArquivo(bytes, mime)) return "O conteúdo do arquivo não confere com o tipo informado.";
  return { bytes, mime };
}

/** Envia ao Storage (com a sessão do usuário: as políticas do bucket conferem o caminho). Já existente = ok. */
async function subir(db: Db, caminho: string, arq: { bytes: Uint8Array; mime: string }) {
  const { error } = await db.storage.from("documentos").upload(caminho, arq.bytes, { contentType: arq.mime, upsert: false });
  if (error && !/exist|duplicate/i.test(error.message)) throw new Error(error.message);
}

const msgDb = (e: { code?: string; message?: string }) => (e.message && (e.code === "P0001" || e.code === "23514" || e.code === "42501") ? e.message : "Não foi possível registrar.");

export async function POST(req: NextRequest) {
  const session = await getSession();
  const bloqueio = await protegerApi(session);
  if (bloqueio) return bloqueio;
  if (!session) return NextResponse.json({ mensagem: "Sessão expirada. Entre novamente." }, { status: 401 });
  if (!session.empresa || !session.profile.active) return NextResponse.json({ revogado: true, mensagem: "Sem acesso à empresa." }, { status: 410 });

  const form = await req.formData().catch(() => null);
  const metaTxt = form?.get("meta");
  if (typeof metaTxt !== "string" || metaTxt.length > 200_000) return rejeitado("Pacote inválido.");
  let bruto: unknown;
  try {
    bruto = JSON.parse(metaTxt);
  } catch {
    return rejeitado("Pacote inválido.");
  }
  const parsed = metaSchema.safeParse(bruto);
  if (!parsed.success) return rejeitado("Pacote inválido.");
  const { dispositivo, item } = parsed.data;

  const db = await createClient({ origem: "app", requestId: `disp:${dispositivo.id}${item ? `:${item.id}` : ""}` });
  const { data: disp } = await db.rpc("sincronizar_dispositivo", { p_id: dispositivo.id, p_nome: dispositivo.nome, p_plataforma: dispositivo.plataforma, p_versao: dispositivo.versao, p_fila: dispositivo.fila });
  if ((disp as { revogado?: boolean } | null)?.revogado !== false) return NextResponse.json({ revogado: true, mensagem: "Aparelho revogado." }, { status: 410 });
  if (!item) return resp({ status: "ok", mensagem: "Aparelho sincronizado.", dados: { versao_minima: (disp as { versao_minima?: string }).versao_minima ?? null } });

  const exigir = (p: Permission) => can(session.profile, p);
  const empresa = session.empresa.id;
  const p = item.payload;

  try {
    switch (item.tipo) {
      // ------------------------------------------------------------ pré-cadastro (com consentimento LGPD)
      case "pre_cadastro": {
        if (!exigir("clientes.write")) return rejeitado("Sem permissão para cadastrar clientes.");
        const v = z.object({
          nome: z.string().trim().min(2).max(200), documento: txt(20), telefone: txt(20), cidade: txt(120), uf: txt(2), interesse: txt(500), observacoes: txt(2000),
          endereco: txt(200), cep: txt(10), numero: txt(20), complemento: txt(100), bairro: txt(100), ponto_referencia: txt(200),
          telefone_recado: txt(20), email: txt(160), senha_gov: txt(100), data_nascimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
          tipo_acao: z.string().refine((t) => TIPOS_ACAO.some((o) => o.value === t)).nullish(), assessor_id: UUID.nullish(),
          recebido_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
          lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
          consentimento: z.object({ aceito: z.literal(true), em: z.string().datetime({ offset: true }), versao: z.string().max(30) }),
        }).safeParse(p);
        if (!v.success) return rejeitado(v.error.issues[0]?.path.join(".") === "consentimento.aceito" ? "Sem o consentimento LGPD o cadastro não é enviado." : "Dados do pré-cadastro inválidos.");
        const d = v.data;
        if (d.cep && onlyDigits(d.cep).length !== 8) return rejeitado("CEP com 8 dígitos.");
        if (d.email && !z.string().email().safeParse(d.email).success) return rejeitado("E-mail inválido.");
        const nasc = d.data_nascimento && d.data_nascimento >= "1900-01-01" && d.data_nascimento <= todayISO() ? d.data_nascimento : null;
        const { data: existe } = await db.from("clientes").select("id").eq("id", item.id).maybeSingle();
        if (existe) return resp({ status: "ok", mensagem: "Já sincronizado.", dados: { cliente_id: item.id } });
        const doc = d.documento ? onlyDigits(d.documento) : null;
        if (doc && !isValidCPF(doc)) return rejeitado("CPF inválido.");
        if (doc) {
          const { data: dup } = await db.rpc("verificar_documento_cliente", { p_documento: doc });
          const j = dup as { existe?: boolean; acessivel?: boolean; cliente_id?: string; carteira?: string } | null;
          if (j?.existe) {
            // cliente já na carteira de quem cadastrou: abre o processo nele (se ainda não houver um do mesmo tipo)
            if (j.acessivel && j.cliente_id && d.tipo_acao) {
              const { data: ja } = await db.from("cliente_casos").select("id").eq("cliente_id", j.cliente_id).eq("tipo", d.tipo_acao).not("status", "in", "(arquivo_morto,indeferido)").limit(1);
              if (!(ja ?? []).length) {
                const hojeD = todayISO();
                const rec = d.recebido_em && d.recebido_em >= "2000-01-01" && d.recebido_em <= hojeD ? d.recebido_em : hojeD;
                const { error: eCaso } = await db.from("cliente_casos").insert({
                  cliente_id: j.cliente_id, origem: "app_campo", tipo: d.tipo_acao, cidade: d.cidade, uf: d.uf?.toUpperCase() ?? null,
                  recebido_em: rec, ano: Number(rec.slice(0, 4)), status: "em_analise",
                });
                if (!eCaso) {
                  return resp({ status: "duplicado", mensagem: `Cliente já cadastrado na sua carteira: o processo de ${d.tipo_acao} foi aberto nele e os documentos vão para ele.`, dados: { cliente_id: j.cliente_id, documento: doc } });
                }
                console.error("[campo/sync] processo no cliente existente", eCaso.code, eCaso.message);
              }
            }
            return resp({
              status: "duplicado",
              mensagem: j.acessivel ? "Cliente já cadastrado na sua carteira: os documentos vão para ele." : `Cliente já existe na carteira ${j.carteira === "administrativo" ? "administrativa" : j.carteira === "juridico" ? "jurídica" : "de outro consultor"}. Peça a transferência ao gestor.`,
              dados: { cliente_id: j.acessivel ? j.cliente_id : null, documento: doc },
            });
          }
        }
        // como o cadastro do Comercial: assessor, tipo de ação e o processo já aberto em análise (data de entrada pode ser retroativa)
        const hoje = todayISO();
        const recebido = d.recebido_em && d.recebido_em >= "2000-01-01" && d.recebido_em <= hoje ? d.recebido_em : hoje;
        let assessor: { id: string; nome: string } | null = null;
        if (d.assessor_id) {
          const { data: a } = await db.from("assessores").select("id, nome").eq("id", d.assessor_id).eq("ativo", true).maybeSingle();
          assessor = (a as { id: string; nome: string } | null) ?? null;
        }
        const { error } = await db.from("clientes").insert({
          id: item.id, nome: d.nome, documento: doc, telefone: d.telefone, whatsapp: d.telefone, cidade: d.cidade, uf: d.uf?.toUpperCase() ?? null,
          endereco: d.endereco, cep: d.cep ? onlyDigits(d.cep) : null, numero: d.numero, complemento: d.complemento, bairro: d.bairro, ponto_referencia: d.ponto_referencia,
          telefone_recado: d.telefone_recado ? onlyDigits(d.telefone_recado) : null, email: d.email, data_nascimento: nasc,
          senha_gov_enc: d.senha_gov ? encrypt(d.senha_gov) : null, tipo_pessoa: "PF",
          tipo_acao: d.tipo_acao ?? null, assessor_id: assessor?.id ?? null,
          observacoes: [d.interesse ? `Interesse: ${d.interesse}` : null, d.observacoes].filter(Boolean).join("\n") || null,
          origem: "consultor_app", status_cadastro: d.tipo_acao ? "pendente_documentacao" : "pre_cadastro", latitude: d.lat ?? null, longitude: d.lng ?? null,
          lgpd_consentimento_em: d.consentimento.em, lgpd_termo_versao: d.consentimento.versao,
          lgpd_consentimento_origem: { canal: "app_campo", dispositivo: dispositivo.id, lat: d.lat ?? null, lng: d.lng ?? null },
        });
        if (error) return error.code === "23505" ? resp({ status: "duplicado", mensagem: "Cliente já cadastrado (CPF)." }) : rejeitado(msgDb(error));
        if (d.tipo_acao) {
          const { error: e2 } = await db.from("cliente_casos").insert({
            cliente_id: item.id, origem: "app_campo", tipo: d.tipo_acao, cidade: d.cidade, uf: d.uf?.toUpperCase() ?? null,
            corretor: assessor ? assessor.nome.toUpperCase().slice(0, 120) : null, recebido_em: recebido, ano: Number(recebido.slice(0, 4)), status: "em_analise",
          });
          if (e2) console.error("[campo/sync] processo do pré-cadastro", e2.code, e2.message);
          return resp({ status: "ok", mensagem: e2 ? "Cliente cadastrado, mas o processo não foi aberto: abra pela ficha." : `Cliente cadastrado e processo de ${d.tipo_acao} aberto em análise.`, dados: { cliente_id: item.id } });
        }
        return resp({ status: "ok", mensagem: "Pré-cadastro enviado.", dados: { cliente_id: item.id } });
      }

      // ------------------------------------------------------------ documento escaneado
      case "documento": {
        if (!exigir("clientes.write")) return rejeitado("Sem permissão para enviar documentos.");
        const v = z.object({ cliente_id: UUID, categoria: z.string().trim().min(2).max(60), nome: z.string().trim().min(1).max(200) }).safeParse(p);
        if (!v.success) return rejeitado("Dados do documento inválidos.");
        const { data: existe } = await db.from("documentos").select("id").eq("id", item.id).maybeSingle();
        if (existe) return resp({ status: "ok", mensagem: "Já sincronizado." });
        const { data: cli } = await db.from("clientes").select("id").eq("id", v.data.cliente_id).maybeSingle();
        if (!cli) return rejeitado("Cliente fora da sua carteira (CPF já cadastrado por outra pessoa) ou ainda não cadastrado. Peça a transferência ao gestor e toque em \"Tentar de novo\", ou escolha outro cliente. O arquivo continua guardado no aparelho.");
        const pasta = `empresas/${empresa}/clientes/${v.data.cliente_id}`;
        let caminho: string;
        let mime: string;
        let tamanho: number;
        const direto = typeof p.storage_path === "string" ? p.storage_path : null;
        if (direto) {
          // arquivo grande: o aparelho enviou direto ao Storage (até 25 MB); aqui só confere e registra
          const chave = direto.slice(pasta.length + 1);
          if (!direto.startsWith(`${pasta}/${item.id}.`) || direto.includes("..") || !/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(chave)) return rejeitado("Caminho do arquivo inválido.");
          const { data: objs } = await db.storage.from("documentos").list(pasta, { search: chave, limit: 5 });
          const obj = objs?.find((o) => o.name === chave);
          if (!obj) return rejeitado("Arquivo não encontrado no armazenamento. Envie de novo.");
          mime = (obj.metadata?.mimetype as string | undefined) ?? "";
          tamanho = Number(obj.metadata?.size ?? 0);
          const remover = () => db.storage.from("documentos").remove([direto]);
          if (!tamanho || tamanho > MAX_DOC_BYTES || !isAllowedMime(mime)) { await remover(); return rejeitado("Arquivo maior que 25 MB ou de tipo não permitido."); }
          const { data: blob } = await db.storage.from("documentos").download(direto);
          const cab = blob ? new Uint8Array(await blob.slice(0, 8192).arrayBuffer()) : null;
          if (!cab || !detectarTipoArquivo(cab, mime)) { await remover(); return rejeitado("O conteúdo do arquivo não confere com o tipo informado."); }
          caminho = direto;
        } else {
          const arq = await arquivoValido(form!.get("arquivo"), ["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"]);
          if (!arq) return rejeitado("Arquivo ausente.");
          if (typeof arq === "string") return rejeitado(arq);
          const ext = arq.mime === "application/pdf" ? "pdf" : arq.mime === "image/png" ? "png" : arq.mime === "image/heic" ? "heic" : arq.mime === "image/webp" ? "webp" : "jpg";
          caminho = `${pasta}/${item.id}.${ext}`;
          await subir(db, caminho, arq);
          mime = arq.mime;
          tamanho = arq.bytes.length;
        }
        const { error } = await db.from("documentos").insert({
          id: item.id, cliente_id: v.data.cliente_id, nome: v.data.nome, categoria: v.data.categoria, storage_path: caminho, mime_type: mime, tamanho, enviado_por: session.userId,
        });
        if (error && error.code !== "23505") return rejeitado(msgDb(error));
        return resp({ status: "ok", mensagem: "Documento enviado para análise." });
      }

      // ------------------------------------------------------------ documento entregue sem arquivo (papel, WhatsApp)
      case "marcar_enviado": {
        if (!exigir("clientes.write")) return rejeitado("Sem permissão para marcar documentos.");
        const v = z.object({ cliente_id: UUID, categoria: z.string().trim().min(2).max(60), observacao: txt(200) }).safeParse(p);
        if (!v.success) return rejeitado("Dados inválidos.");
        const { data: cliM } = await db.from("clientes").select("id").eq("id", v.data.cliente_id).maybeSingle();
        if (!cliM) return rejeitado("Cliente fora da sua carteira ou ainda não cadastrado. Peça a transferência ao gestor e toque em \"Tentar de novo\", ou escolha outro cliente.");
        const { data: ja } = await db.from("documentos").select("id").eq("cliente_id", v.data.cliente_id).eq("categoria", v.data.categoria).eq("marcado_enviado", true).is("excluido_em", null).limit(1);
        if ((ja ?? []).length) return resp({ status: "ok", mensagem: "Documento já estava marcado como entregue." });
        const { error } = await db.rpc("marcar_documento_enviado", { p_cliente: v.data.cliente_id, p_categoria: v.data.categoria, p_doc: null, p_obs: v.data.observacao ?? "marcado pelo app de campo" });
        if (error) return rejeitado(msgDb(error));
        return resp({ status: "ok", mensagem: "Documento marcado como entregue." });
      }

      // ------------------------------------------------------------ rota
      case "iniciar_rota": {
        if (!exigir("rotas.executar")) return rejeitado("Sem permissão para executar rotas.");
        const v = z.object({ rota_id: UUID, lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), hodometro: z.number().int().min(0).max(9_999_999).nullish() }).safeParse(p);
        if (!v.success) return rejeitado("Dados de início inválidos.");
        let foto: string | null = null;
        const arq = await arquivoValido(form!.get("foto"), ["image/jpeg"]);
        if (typeof arq === "string") return rejeitado(arq);
        if (arq) { foto = `empresas/${empresa}/rotas/${v.data.rota_id}/${item.id}-hodometro.jpg`; await subir(db, foto, arq); }
        const { error } = await db.rpc("iniciar_rota", { p_rota: v.data.rota_id, p_lat: v.data.lat, p_lng: v.data.lng, p_hodometro: v.data.hodometro ?? null, p_foto: foto });
        if (error) {
          const { data: r } = await db.from("rotas").select("status, consultor_id").eq("id", v.data.rota_id).maybeSingle();
          if (r && r.consultor_id === session.userId && r.status !== "planejada") return resp({ status: "ok", mensagem: "Rota já iniciada." });
          return rejeitado(msgDb(error));
        }
        return resp({ status: "ok", mensagem: "Rota iniciada." });
      }
      case "checkin": {
        if (!exigir("rotas.executar")) return rejeitado("Sem permissão para check-in.");
        const v = z.object({
          rota_id: UUID, parada_id: UUID, tipo: z.enum(["chegada", "saida"]), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
          precisao: z.number().min(0).max(100000).nullish(), dispositivo_em: z.string().datetime({ offset: true }).nullish(),
          resultado: z.string().refine((r) => CHECKIN_RESULTADOS.some((o) => o.value === r)).nullish(), observacao: txt(2000), justificativa: txt(500), mock: z.boolean().optional(),
        }).safeParse(p);
        if (!v.success) return rejeitado("Dados do check-in inválidos.");
        const d = v.data;
        let foto: string | null = null;
        const arq = await arquivoValido(form!.get("foto"), ["image/jpeg"]);
        if (typeof arq === "string") return rejeitado(arq);
        if (arq) { foto = `empresas/${empresa}/rotas/${d.rota_id}/${item.id}.jpg`; await subir(db, foto, arq); }
        const { data, error } = await db.rpc("registrar_checkin", {
          p_id: item.id, p_parada: d.parada_id, p_tipo: d.tipo, p_lat: d.lat, p_lng: d.lng, p_precisao: d.precisao ?? null, p_dispositivo_em: d.dispositivo_em ?? null,
          p_resultado: d.resultado ?? null, p_observacao: d.observacao, p_justificativa: d.justificativa, p_mock: d.mock ?? false, p_foto: foto, p_dispositivo: dispositivo.id,
        });
        if (error) return rejeitado(msgDb(error));
        const r = data as { dentro_do_raio?: boolean | null; distancia_m?: number | null; flags?: string[] };
        return resp({ status: "ok", mensagem: r.dentro_do_raio === false ? `Registrado fora do raio (${r.distancia_m} m), para revisão.` : "Check-in registrado.", dados: r });
      }
      case "finalizar_rota": {
        if (!exigir("rotas.executar")) return rejeitado("Sem permissão para executar rotas.");
        const v = z.object({
          rota_id: UUID, lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), hodometro: z.number().int().min(0).max(9_999_999).nullish(),
          nao_realizadas: z.array(z.object({ parada_id: UUID, motivo: z.string().trim().min(2).max(500) })).max(500).default([]),
        }).safeParse(p);
        if (!v.success) return rejeitado("Dados de encerramento inválidos.");
        let foto: string | null = null;
        const arq = await arquivoValido(form!.get("foto"), ["image/jpeg"]);
        if (typeof arq === "string") return rejeitado(arq);
        if (arq) { foto = `empresas/${empresa}/rotas/${v.data.rota_id}/${item.id}-hodometro.jpg`; await subir(db, foto, arq); }
        const { data, error } = await db.rpc("finalizar_rota", { p_rota: v.data.rota_id, p_lat: v.data.lat ?? null, p_lng: v.data.lng ?? null, p_hodometro: v.data.hodometro ?? null, p_foto: foto, p_nao_realizadas: v.data.nao_realizadas });
        if (error) {
          const { data: r } = await db.from("rotas").select("status, consultor_id").eq("id", v.data.rota_id).maybeSingle();
          if (r && r.consultor_id === session.userId && (r.status === "concluida" || r.status === "aprovada")) return resp({ status: "ok", mensagem: "Rota já finalizada." });
          return rejeitado(msgDb(error));
        }
        return resp({ status: "ok", mensagem: "Rota finalizada e enviada para aprovação.", dados: data as Record<string, unknown> });
      }

      // ------------------------------------------------------------ checklist do veículo (saída/chegada)
      case "checklist": {
        if (!exigir("rotas.executar")) return rejeitado("Sem permissão para executar rotas.");
        const v = z.object({
          rota_id: UUID, momento: z.enum(["saida", "chegada"]), km: z.number().int().min(0).max(9_999_999),
          nivel_tanque: z.enum(["reserva", "1/4", "1/2", "3/4", "cheio"]), avaria: z.boolean().default(false), avaria_descricao: txt(2000),
          // formato novo (app 1.1+): itens conferidos, observação, GPS e hora do aparelho
          itens: z.record(z.enum(ITENS_CHECKLIST.map((i) => i.chave) as [ChaveItem, ...ChaveItem[]]), z.enum(["ok", "problema"])).nullish(),
          observacao: txt(2000),
          lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), precisao: z.number().min(0).max(100000).nullish(),
          dispositivo_em: z.string().datetime({ offset: true }).nullish(),
        }).safeParse(p);
        if (!v.success) return rejeitado("Dados do checklist inválidos.");
        const d = v.data;
        const { data: existe } = await db.from("rota_checklists").select("id").eq("rota_id", d.rota_id).eq("momento", d.momento).maybeSingle();
        if (existe) return resp({ status: "ok", mensagem: "Checklist já registrado." });
        if (d.avaria && (d.avaria_descricao ?? "").length < 10) return rejeitado("Descreva a avaria (mínimo 10 caracteres).");
        const novo = !!d.itens;
        // confere tudo antes de subir qualquer arquivo
        const arquivos: { campo: string; arq: { bytes: Uint8Array; mime: string } }[] = [];
        for (const f of [...FOTOS_CHECKLIST.map((x) => ({ campo: x.campo as string, obrigatoria: x.campo === "foto" || (novo && x.obrigatoria) })), ...FOTOS_AVARIA.map((c) => ({ campo: c as string, obrigatoria: false }))]) {
          const arq = await arquivoValido(form!.get(f.campo), ["image/jpeg"]);
          if (typeof arq === "string") return rejeitado(arq);
          if (!arq) {
            if (f.obrigatoria) return rejeitado(f.campo === "foto" ? "A foto do painel é obrigatória." : "Faltam fotos do veículo (frente, traseira e laterais).");
            continue;
          }
          arquivos.push({ campo: f.campo, arq });
        }
        let ass: { bytes: Uint8Array; mime: string } | null = null;
        if (d.avaria) {
          const a = await arquivoValido(form!.get("assinatura"), ["image/png"]);
          if (!a) return rejeitado("Assine o relatório de avaria.");
          if (typeof a === "string") return rejeitado(a);
          ass = a;
        }
        const base = `empresas/${empresa}/rotas/${d.rota_id}`;
        let fotoPath = "";
        const fotos: { tipo: string; path: string }[] = [];
        for (const { campo, arq } of arquivos) {
          const caminho = campo === "foto" ? `${base}/checklist-${d.momento}-${item.id}.jpg` : `${base}/checklist-${d.momento}-${item.id}-${campo.replace("foto_", "")}.jpg`;
          await subir(db, caminho, arq);
          if (campo === "foto") fotoPath = caminho;
          else fotos.push({ tipo: campo.replace("foto_", ""), path: caminho });
        }
        let assinatura: string | null = null;
        if (ass) {
          assinatura = `${base}/avaria-${item.id}.png`;
          await subir(db, assinatura, ass);
        }
        const { error } = await db.from("rota_checklists").insert({
          id: item.id, rota_id: d.rota_id, momento: d.momento, km: d.km, nivel_tanque: d.nivel_tanque, foto_painel: fotoPath,
          avaria: d.avaria, avaria_descricao: d.avaria ? d.avaria_descricao : null, assinatura_path: assinatura,
          fotos, itens: d.itens ?? {}, observacao: d.observacao, lat: d.lat ?? null, lng: d.lng ?? null, precisao_m: d.precisao ?? null, dispositivo_em: d.dispositivo_em ?? null,
        });
        // banco ainda sem as colunas novas (SQL não aplicado): fica na fila e tenta de novo depois
        if (error && (error.code === "PGRST204" || error.code === "42703")) throw new Error(`checklist: ${error.message}`);
        if (error) return error.code === "23505" ? resp({ status: "ok", mensagem: "Checklist já registrado." }) : rejeitado(msgDb(error));
        return resp({ status: "ok", mensagem: d.momento === "saida" ? (d.avaria ? "Checklist de saída registrado com o dano que o carro já tinha." : "Checklist de saída registrado.") : d.avaria ? "Checklist de chegada e relatório de avaria registrados." : "Checklist de chegada registrado." });
      }

      // ------------------------------------------------------------ assinatura do relatório da rota
      case "assinatura_rota": {
        if (!exigir("rotas.executar")) return rejeitado("Sem permissão para executar rotas.");
        const v = z.object({ rota_id: UUID, nome: z.string().trim().min(2).max(160), usuario_id: UUID.nullish(), papel: z.enum(["responsavel", "participante"]) }).safeParse(p);
        if (!v.success) return rejeitado("Dados da assinatura inválidos.");
        const { data: existe } = await db.from("rota_assinaturas").select("id").eq("id", item.id).maybeSingle();
        if (existe) return resp({ status: "ok", mensagem: "Assinatura já registrada." });
        const ass = await arquivoValido(form!.get("assinatura"), ["image/png"]);
        if (!ass) return rejeitado("Assinatura ausente.");
        if (typeof ass === "string") return rejeitado(ass);
        const caminho = `empresas/${empresa}/rotas/${v.data.rota_id}/assinatura-${item.id}.png`;
        await subir(db, caminho, ass);
        const { error } = await db.from("rota_assinaturas").insert({
          id: item.id, rota_id: v.data.rota_id, nome: v.data.nome, usuario_id: v.data.usuario_id ?? null, papel: v.data.papel, assinatura_path: caminho,
        });
        if (error && error.code !== "23505") return rejeitado(msgDb(error));
        return resp({ status: "ok", mensagem: `Relatório assinado por ${v.data.nome}.` });
      }

      // ------------------------------------------------------------ despesa com comprovante
      case "despesa": {
        if (!exigir("despesas.lancar")) return rejeitado("Sem permissão para lançar despesas.");
        const v = z.object({
          rota_id: UUID.nullish(), tipo: z.string().refine((t) => DESPESA_TIPOS.some((o) => o.value === t)), valor: z.number().positive().max(99999),
          data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), descricao: txt(500), hodometro: z.number().int().min(0).max(9_999_999).nullish(),
        }).safeParse(p);
        if (!v.success) return rejeitado("Dados da despesa inválidos.");
        const { data: existe } = await db.from("despesas_rota").select("id").eq("id", item.id).maybeSingle();
        if (existe) return resp({ status: "ok", mensagem: "Já sincronizado." });
        let comprovante: string | null = null;
        const arq = await arquivoValido(form!.get("comprovante"), ["image/jpeg", "application/pdf"]);
        if (typeof arq === "string") return rejeitado(arq);
        if (arq) { comprovante = `empresas/${empresa}/despesas/${session.userId}/${item.id}.${arq.mime === "application/pdf" ? "pdf" : "jpg"}`; await subir(db, comprovante, arq); }
        const { error } = await db.from("despesas_rota").insert({
          id: item.id, rota_id: v.data.rota_id ?? null, consultor_id: session.userId, tipo: v.data.tipo, valor: Math.round(v.data.valor * 100) / 100,
          data: v.data.data, descricao: v.data.descricao, hodometro: v.data.hodometro ?? null, comprovante_path: comprovante,
        });
        if (error && error.code !== "23505") return rejeitado(msgDb(error));
        return resp({ status: "ok", mensagem: "Despesa enviada para aprovação." });
      }

      // ------------------------------------------------------------ ponto (fase 7)
      case "ponto": {
        if (!exigir("ponto.registrar")) return rejeitado("Sem permissão para registrar ponto.");
        const v = z.object({
          tipo: z.enum(["entrada", "intervalo_inicio", "intervalo_fim", "saida"]), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
          precisao: z.number().min(0).max(100000).nullish(), dispositivo_em: z.string().datetime({ offset: true }),
        }).safeParse(p);
        if (!v.success) return rejeitado("Marcação inválida.");
        const { data, error } = await db.rpc("registrar_ponto", {
          p_id: item.id, p_tipo: v.data.tipo, p_lat: v.data.lat ?? null, p_lng: v.data.lng ?? null, p_precisao: v.data.precisao ?? null,
          p_dispositivo_em: v.data.dispositivo_em, p_dispositivo: dispositivo.id, p_offline: true,
        });
        if (error) return rejeitado(msgDb(error));
        return resp({ status: "ok", mensagem: "Marcação de ponto registrada.", dados: data as Record<string, unknown> });
      }
      default:
        return rejeitado("Tipo de registro desconhecido.");
    }
  } catch (e) {
    console.error("[campo/sync]", item.tipo, e instanceof Error ? e.message : e);
    return NextResponse.json({ mensagem: "Falha temporária. O app tenta de novo." }, { status: 503 });
  }
}
