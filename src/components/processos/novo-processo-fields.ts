import type { FieldDef } from "@/components/ui/form";
import { TIPOS_ACAO, UFS, type Option } from "@/lib/constants";

/** Campos para abrir mais um processo (benefício) para um cliente já cadastrado. */
export function novoProcessoFields(assessores: Option[]): FieldDef[] {
  return [
    { name: "tipo", label: "Tipo de ação", type: "select", options: TIPOS_ACAO, required: true, span: 3 },
    { name: "recebido_em", label: "Entrada no escritório", type: "date", span: 3, help: "Pode ser retroativa (data real em que chegou)." },
    { name: "assessor_id", label: "Assessor", type: "select", options: assessores, emptyOption: "Sem assessor", span: 6 },
    { name: "cidade", label: "Cidade", span: 4 },
    { name: "uf", label: "UF", type: "select", options: UFS, span: 2 },
    { name: "contrato_assinado", label: "Contrato deste processo já assinado", type: "checkbox", span: 6 },
    { name: "observacoes", label: "Observação (para diferenciar dos outros processos)", type: "textarea", rows: 2, span: 6, placeholder: "Ex.: segundo filho, nascido em 03/2026; novo requerimento após indeferimento…" },
    {
      name: "mesmo_tipo",
      label: "É outro processo do mesmo tipo (não é duplicidade)",
      type: "checkbox",
      span: 6,
      help: "Marque só se o cliente já tiver um processo ativo deste mesmo tipo e este for um processo diferente.",
    },
  ];
}
