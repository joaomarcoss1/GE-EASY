"use client";
import { useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderPlus } from "lucide-react";
import { ResourceForm, type FieldDef } from "@/components/ui/form";
import { cadastrarClienteComercial } from "@/lib/actions/comercial";
import { registerDocumento } from "@/lib/actions/documentos";
import { createClient } from "@/lib/supabase/client";
import { sanitizeFileName } from "@/components/documentos/mime";
import { categoriaPeloNome } from "@/lib/documentos/categoria-pelo-nome";
import type { ActionState } from "@/lib/actions/types";
import { TIPOS_ACAO, UFS, type Option } from "@/lib/constants";
import { TERMO_LGPD_VERSAO } from "@/app/(app)/clientes/fields";

const ACEITOS = "application/pdf,image/jpeg,.pdf,.jpg,.jpeg";
const MAX_MB = 20;
const MAX_ARQUIVOS = 10;

export function cadastroClienteFields(assessores: Option[]): FieldDef[] {
  return [
    { name: "nome", label: "Nome completo", required: true, span: 6, section: "Dados do cliente" },
    { name: "documento", label: "CPF", type: "documento", required: true, span: 3 },
    { name: "email", label: "E-mail", type: "email", span: 3 },
    { name: "telefone", label: "Telefone", type: "tel", required: true, span: 3 },
    { name: "telefone_recado", label: "Telefone de recado", type: "tel", span: 3 },
    { name: "senha_gov", label: "Senha gov.br", type: "password", span: 3, help: "Guardada criptografada. Só aparece para quem pode editar o cliente, e cada consulta fica registrada." },
    { name: "tipo_acao", label: "Tipo de ação", type: "select", options: TIPOS_ACAO, required: true, span: 3 },
    { name: "recebido_em", label: "Entrada no escritório", type: "date", span: 3, help: "Já estava no escritório antes? Informe a data real (retroativa). Em branco = hoje." },
    { name: "assessor_id", label: "Assessor", type: "select", options: assessores, emptyOption: "Sem assessor", span: 3, help: assessores.length ? undefined : "Nenhum assessor cadastrado ainda (menu Comercial › Assessores)." },
    { name: "cep", label: "CEP", type: "cep", span: 2, section: "Endereço", help: "Digite o CEP para preencher rua, bairro e cidade." },
    { name: "endereco", label: "Rua / logradouro", span: 4 },
    { name: "numero", label: "Número", span: 2, placeholder: "Ex.: 125 ou S/N" },
    { name: "complemento", label: "Complemento", span: 4, placeholder: "Casa, apto, bloco, lote…" },
    { name: "bairro", label: "Bairro / povoado", span: 3 },
    { name: "cidade", label: "Cidade", required: true, span: 3 },
    { name: "uf", label: "UF", type: "select", options: UFS, required: true, span: 2 },
    { name: "ponto_referencia", label: "Ponto de referência", span: 4, placeholder: "Ex.: perto da escola municipal, zona rural" },
    { name: "documentos", label: "Documentos do cliente (se houver)", type: "file", multiple: true, placeholder: ACEITOS, span: 6, section: "Anexos", help: `PDF ou JPEG, até ${MAX_MB} MB cada arquivo.` },
    { name: "contrato", label: "Contrato assinado (se houver)", type: "file", multiple: true, placeholder: ACEITOS, span: 6, help: `PDF ou JPEG, até ${MAX_MB} MB cada arquivo.` },
    {
      name: "lgpd_consentimento",
      label: "O titular autorizou o tratamento dos dados para atendimento e contratação (LGPD)",
      type: "checkbox",
      required: true,
      span: 6,
      section: "Consentimento",
      help: `Registramos data, hora, usuário e a versão do termo (${TERMO_LGPD_VERSAO}).`,
    },
  ];
}

const mimeDe = (f: File) => {
  const ext = (f.name.split(".").pop() ?? "").toLowerCase();
  if (f.type === "application/pdf" || ext === "pdf") return "application/pdf";
  if (["image/jpeg", "image/jpg"].includes(f.type) || ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return null;
};

/**
 * Formulário de cadastro do comercial. Os anexos não passam pelo servidor (limite de 4,5 MB da hospedagem):
 * o cliente é cadastrado primeiro e cada arquivo vai direto do navegador ao Storage (até 20 MB), sendo registrado
 * e conferido (tipo real do arquivo) por `registerDocumento`. Ao terminar, abre a ficha do cliente.
 */
export function CadastroClienteForm({ assessores, empresaId }: { assessores: Option[]; empresaId: string }) {
  const router = useRouter();

  const cadastrar = useCallback(async (prev: ActionState, fd: FormData): Promise<ActionState> => {
    const arquivos = (campo: string) => fd.getAll(campo).filter((f): f is File => f instanceof File && f.size > 0);
    const documentos = arquivos("documentos");
    const contrato = arquivos("contrato");
    for (const [campo, lista] of [["documentos", documentos], ["contrato", contrato]] as const) {
      if (lista.length > MAX_ARQUIVOS) return { error: `Envie no máximo ${MAX_ARQUIVOS} arquivos de uma vez.`, fieldErrors: { [campo]: "Arquivos demais" } };
      for (const f of lista) {
        if (!mimeDe(f)) return { error: `${f.name}: envie só PDF ou JPEG.`, fieldErrors: { [campo]: "Tipo não aceito" } };
        if (f.size > MAX_MB * 1024 * 1024) return { error: `${f.name}: o arquivo passa de ${MAX_MB} MB.`, fieldErrors: { [campo]: `Acima de ${MAX_MB} MB` } };
      }
    }
    // o servidor recebe só os dados; os arquivos seguem depois, direto ao Storage
    fd.delete("documentos");
    fd.delete("contrato");
    if (documentos.length) fd.set("vai_documentos", "true");
    if (contrato.length) fd.set("vai_contrato", "true");
    const r = await cadastrarClienteComercial(prev, fd);
    if (!r.ok || !r.id || !(documentos.length + contrato.length)) return r;

    const supabase = createClient();
    const falhas: string[] = [];
    for (const [categoria, lista] of [["documentos_pessoais", documentos], ["contrato_assinado", contrato]] as const) {
      for (const f of lista) {
        const path = `empresas/${empresaId}/clientes/${r.id}/${crypto.randomUUID()}-${sanitizeFileName(f.name)}`;
        const { error } = await supabase.storage.from("documentos").upload(path, f, { contentType: mimeDe(f)!, upsert: false, cacheControl: "3600" });
        if (error) { falhas.push(f.name); continue; }
        // o nome do arquivo diz o que ele é (ex.: "procuração e contrato"); no campo do contrato, vale só contrato/procuração
        const sugerida = categoriaPeloNome(f.name);
        const cat = categoria === "contrato_assinado"
          ? (sugerida && ["contrato_assinado", "contrato_procuracao", "procuracao"].includes(sugerida) ? sugerida : "contrato_assinado")
          : (sugerida ?? categoria);
        const reg = await registerDocumento({ cliente_id: r.id, processo_id: null, storage_path: path, nome: f.name.slice(0, 255), categoria: cat });
        if (!reg.ok) falhas.push(f.name);
      }
    }
    const enviados = documentos.length + contrato.length - falhas.length;
    return {
      ...r,
      message: falhas.length
        ? `Cliente cadastrado, mas ${falhas.length} arquivo(s) não foram enviados: ${falhas.join(", ")}. Envie de novo na ficha do cliente, aba Documentos.`
        : `Cliente cadastrado com ${enviados} anexo(s).`,
    };
  }, [empresaId]);

  return (
    <ResourceForm
      action={cadastrar}
      fields={cadastroClienteFields(assessores)}
      submitLabel="Cadastrar cliente"
      onSuccess={(s) => s.id && router.push(`/clientes/${s.id}`)}
      errorExtra={(s) =>
        s.id ? (
          <Link href={`/clientes/${s.id}?novo_processo=1`} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-semibold text-brand-700 shadow-sm hover:bg-brand-50 dark:bg-surface dark:text-brand-200">
            <FolderPlus className="h-4 w-4" /> Abrir mais um processo para este cliente
          </Link>
        ) : null
      }
    />
  );
}
