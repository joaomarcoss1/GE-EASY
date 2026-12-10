"use client";
import { FormDrawerButton } from "@/components/ui/form-drawer";
import { editarEncaminhamento } from "@/lib/actions/comercial";

/**
 * Lápis para corrigir o texto do encaminhamento. Só aparece para quem escreveu (o banco confere de novo).
 * Com `encaminhamentoId` edita aquele envio do histórico; só com `casoId`, o último envio do processo.
 */
export function EditarEncaminhamentoButton({ encaminhamentoId, casoId, texto }: { encaminhamentoId?: string; casoId?: string; texto: string | null }) {
  return (
    <FormDrawerButton
      action={editarEncaminhamento}
      fields={[{ name: "observacao", label: "O que precisa ser feito", type: "textarea", rows: 5, required: true, span: 6 }]}
      values={{ observacao: texto ?? "" }}
      hidden={{ ...(encaminhamentoId ? { encaminhamento_id: encaminhamentoId } : {}), ...(casoId ? { caso_id: casoId } : {}) }}
      title="Editar texto do encaminhamento"
      description="Só você, que escreveu, pode corrigir este texto. Quem recebeu passa a ver a versão nova."
      icon="edit"
      variant="ghost"
      size="icon"
      submitLabel="Salvar texto"
      width="max-w-lg"
    />
  );
}
