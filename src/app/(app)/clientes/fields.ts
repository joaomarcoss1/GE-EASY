import type { FieldDef } from "@/components/ui/form";
import { CLIENTE_STATUS, ORIGENS, TIPOS_ACAO, UFS, type Option } from "@/lib/constants";

export const TERMO_LGPD_VERSAO = "2026-10";

/** Situações possíveis no cadastro novo (o restante do ciclo é conduzido pela análise documental). */
const SITUACAO_INICIAL: Option[] = [
  { value: "pre_cadastro", label: "Pré-cadastro (dados mínimos)" },
  { value: "pendente_documentacao", label: "Coletar documentação (abre o prazo)" },
];

export function clienteFields(consultores: Option[], canTransfer: boolean, novo = false, assessores: Option[] = []): FieldDef[] {
  return [
    { name: "tipo_pessoa", label: "Tipo", type: "select", options: [{ value: "PF", label: "Pessoa física" }, { value: "PJ", label: "Pessoa jurídica" }], emptyOption: false, span: 2, section: "Identificação" },
    { name: "nome", label: "Nome / Razão social", required: true, span: 4 },
    { name: "documento", label: "CPF / CNPJ", type: "documento", span: 2 },
    { name: "rg", label: "RG / IE", span: 2 },
    { name: "data_nascimento", label: "Nascimento / Fundação", type: "date", span: 2 },
    { name: "email", label: "E-mail", type: "email", span: 3, section: "Contato" },
    { name: "telefone", label: "Telefone", type: "tel", span: 3 },
    { name: "whatsapp", label: "WhatsApp", type: "tel", span: 3 },
    { name: "telefone_recado", label: "Telefone de recado", type: "tel", span: 3 },
    { name: "origem", label: "Origem do contato", type: "select", options: ORIGENS, span: 3 },
    { name: "tipo_acao", label: "Tipo de ação", type: "select", options: TIPOS_ACAO, span: 3 },
    { name: "assessor_id", label: "Assessor", type: "select", options: assessores, emptyOption: "Sem assessor", span: 3 },
    { name: "senha_gov", label: "Senha gov.br", type: "password", span: 6, help: "Guardada criptografada. Deixe em branco para manter a atual; preencha só para trocar." },
    { name: "cep", label: "CEP", type: "cep", span: 2, section: "Endereço", help: "Digite o CEP para preencher rua, bairro e cidade." },
    { name: "endereco", label: "Rua / logradouro", span: 4 },
    { name: "numero", label: "Número", span: 2, placeholder: "Ex.: 125 ou S/N" },
    { name: "complemento", label: "Complemento", span: 4, placeholder: "Casa, apto, bloco, lote…" },
    { name: "bairro", label: "Bairro / povoado", span: 3 },
    { name: "cidade", label: "Cidade", span: 3 },
    { name: "uf", label: "UF", type: "select", options: UFS, span: 2 },
    { name: "ponto_referencia", label: "Ponto de referência", span: 4, placeholder: "Ex.: perto da escola municipal, zona rural" },
    { name: "latitude,longitude", label: "Local no mapa", type: "local", help: "Marque a porta do cliente: usado nas rotas e no check-in das visitas." },
    { name: "profissao", label: "Profissão / Ramo", span: 3, section: "Perfil comercial" },
    { name: "renda_mensal", label: "Renda / Faturamento mensal", type: "money", span: 3 },
    { name: "status", label: "Status comercial", type: "select", options: CLIENTE_STATUS, emptyOption: false, span: 2 },
    ...(novo ? [{ name: "status_cadastro", label: "Situação do cadastro", type: "select", options: SITUACAO_INICIAL, emptyOption: false, span: 4 } as FieldDef] : []),
    ...(canTransfer ? [{ name: "consultor_id", label: "Assessor responsável", type: "select", options: consultores, emptyOption: "Eu mesmo", span: 4 } as FieldDef] : []),
    { name: "tags", label: "Etiquetas", placeholder: "Ex.: VIP, indicação João, frota", help: "Separe por vírgula", span: 6 },
    { name: "observacoes", label: "Observações", type: "textarea", rows: 4, span: 6 },
    ...(novo
      ? [{
          name: "lgpd_consentimento",
          label: "O titular autorizou o tratamento dos dados para atendimento e contratação (LGPD)",
          type: "checkbox",
          required: true,
          help: `Registramos data, hora, usuário e a versão do termo (${TERMO_LGPD_VERSAO}).`,
          span: 6,
          section: "Consentimento",
        } as FieldDef]
      : []),
  ];
}
