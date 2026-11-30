"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderPlus } from "lucide-react";
import { ResourceForm, type FieldDef } from "@/components/ui/form";
import { cadastrarClienteComercial } from "@/lib/actions/comercial";
import { TIPOS_ACAO, UFS, type Option } from "@/lib/constants";
import { TERMO_LGPD_VERSAO } from "@/app/(app)/clientes/fields";

const ACEITOS = "application/pdf,image/jpeg,.pdf,.jpg,.jpeg";

export function cadastroClienteFields(assessores: Option[]): FieldDef[] {
  return [
    { name: "nome", label: "Nome completo", required: true, span: 6, section: "Dados do cliente" },
    { name: "documento", label: "CPF", type: "documento", required: true, span: 3 },
    { name: "email", label: "E-mail", type: "email", span: 3 },
    { name: "telefone", label: "Telefone", type: "tel", required: true, span: 3 },
    { name: "telefone_recado", label: "Telefone de recado", type: "tel", span: 3 },
    { name: "senha_gov", label: "Senha gov.br", type: "password", span: 3, help: "Guardada criptografada. Só aparece para quem pode editar o cliente, e cada consulta fica registrada." },
    { name: "tipo_acao", label: "Tipo de ação", type: "select", options: TIPOS_ACAO, required: true, span: 3 },
    { name: "assessor_id", label: "Assessor", type: "select", options: assessores, emptyOption: "Sem assessor", span: 6, help: assessores.length ? undefined : "Nenhum assessor cadastrado ainda (menu Comercial › Assessores)." },
    { name: "cep", label: "CEP", type: "cep", span: 2, section: "Endereço", help: "Digite o CEP para preencher rua, bairro e cidade." },
    { name: "endereco", label: "Rua / logradouro", span: 4 },
    { name: "numero", label: "Número", span: 2, placeholder: "Ex.: 125 ou S/N" },
    { name: "complemento", label: "Complemento", span: 4, placeholder: "Casa, apto, bloco, lote…" },
    { name: "bairro", label: "Bairro / povoado", span: 3 },
    { name: "cidade", label: "Cidade", required: true, span: 3 },
    { name: "uf", label: "UF", type: "select", options: UFS, required: true, span: 2 },
    { name: "ponto_referencia", label: "Ponto de referência", span: 4, placeholder: "Ex.: perto da escola municipal, zona rural" },
    { name: "documentos", label: "Documentos do cliente (se houver)", type: "file", multiple: true, placeholder: ACEITOS, span: 6, section: "Anexos", help: "PDF ou JPEG. Neste cadastro, todos os anexos devem somar até 3 MB; envie arquivos maiores pela ficha do cliente." },
    { name: "contrato", label: "Contrato assinado (se houver)", type: "file", multiple: true, placeholder: ACEITOS, span: 6, help: "PDF ou JPEG. Entra na soma de 3 MB dos anexos deste cadastro." },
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

/** Formulário de cadastro do comercial; ao salvar, abre a ficha do cliente. */
export function CadastroClienteForm({ assessores }: { assessores: Option[] }) {
  const router = useRouter();
  return (
    <ResourceForm
      action={cadastrarClienteComercial}
      fields={cadastroClienteFields(assessores)}
      maxTotalFileBytes={3 * 1024 * 1024}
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
