import type { FieldDef } from "@/components/ui/form";
import type { Option } from "@/lib/constants";

/** Campos editáveis do processo (protocolo e estado atual são obrigatórios quando habilitado). */
export const CASO_FIELDS: FieldDef[] = [
  { name: "recebido_em", label: "Data de entrada no escritório", type: "date", span: 6, help: "Pode ser retroativa: use a data em que o processo chegou ao escritório, mesmo que tenha sido lançado no sistema só agora." },
  { name: "protocolo_inss", label: "Protocolo do INSS", span: 6, placeholder: "Número do protocolo", help: "Obrigatório para processos habilitados." },
  { name: "situacao_atual", label: "Estado atual do processo", type: "textarea", rows: 2, span: 6, placeholder: "Ex.: aguardando perícia em 12/12; em análise no INSS" },
  { name: "observacoes", label: "Observações", type: "textarea", rows: 4, span: 6 },
  { name: "pericia_em", label: "Perícia do INSS", type: "date", span: 3, section: "Prazos (alertam o setor responsável)" },
  { name: "avaliacao_em", label: "Avaliação social", type: "date", span: 3 },
  { name: "prazo_em", label: "Prazo do processo", type: "date", span: 3, help: "Ex.: aguardando idade, retorno do INSS, entrega de documento." },
  { name: "prazo_motivo", label: "Motivo do prazo", span: 3, placeholder: "Ex.: completa a idade" },
];

/**
 * Campos do "Editar processo". Com `pessoas` (só para a gestão), inclui a correção de quem habilitou e quando,
 * que conta nos relatórios da pessoa.
 */
export function casoFields(pessoas?: Option[]): FieldDef[] {
  if (!pessoas) return CASO_FIELDS;
  return [
    ...CASO_FIELDS,
    { name: "habilitado_em", label: "Habilitado em", type: "date", span: 3, section: "Habilitação (correção pela gestão)" },
    { name: "habilitado_por", label: "Habilitado por", type: "select", options: pessoas, emptyOption: "Não informado", span: 3, help: "Quem habilitou: conta nos relatórios dessa pessoa." },
  ];
}
