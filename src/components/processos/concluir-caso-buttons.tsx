"use client";
import { FormDrawerButton } from "@/components/ui/form-drawer";
import type { FieldDef } from "@/components/ui/form";
import { cumprirCaso, concederCaso } from "@/lib/actions/comercial";
import { todayISO } from "@/lib/format";
import type { PessoasPorSetor } from "./encaminhar-button";

/**
 * Botões de conclusão do processo:
 *  - "Pendência cumprida" (status pendência) e "Exigência cumprida" (status exigência): enviam para análise ou habilitação;
 *  - "Concedido": benefício concedido, o processo vai para o arquivo.
 */
export function ConcluirCasoButtons({
  casoId,
  cliente,
  tipo,
  status,
  podeRestritos,
  pessoas,
}: {
  casoId: string;
  cliente: string;
  tipo: string;
  status: string;
  podeRestritos: boolean;
  pessoas?: PessoasPorSetor;
}) {
  const opcoesPessoas = [
    ...(pessoas?.analise ?? []).map((p) => ({ value: p.id, label: `${p.nome} (Análise)` })),
    ...(pessoas?.comercial ?? []).filter((p) => !(pessoas?.analise ?? []).some((a) => a.id === p.id)).map((p) => ({ value: p.id, label: `${p.nome} (Habilitação/Comercial)` })),
  ];
  const cumprirFields = (oque: string): FieldDef[] => [
    {
      name: "destino",
      label: "Para onde o processo vai",
      type: "select",
      required: true,
      span: 6,
      options: [
        { value: "analise", label: "Análise" },
        { value: "habilitacao", label: "Habilitação" },
      ],
    },
    { name: "destinatario_id", label: "Quem recebe (opcional)", type: "select", options: opcoesPessoas, emptyOption: "O setor todo", span: 6, help: "Sem ninguém escolhido, o setor inteiro é avisado." },
    { name: "observacao", label: `O que foi feito (${oque})`, type: "textarea", rows: 3, span: 6, placeholder: "Ex.: cliente assinou a procuração; documento enviado ao INSS" },
  ];
  const descricao = `${cliente} · ${tipo}`;

  return (
    <>
      {status === "pendencia" && podeRestritos && (
        <FormDrawerButton
          action={cumprirCaso}
          fields={cumprirFields("pendência")}
          values={{ destino: "analise" }}
          hidden={{ caso_id: casoId, tipo: "pendencia" }}
          title="Pendência cumprida"
          description={descricao}
          label="Pendência cumprida"
          icon="none"
          variant="outline"
          size="sm"
          submitLabel="Confirmar pendência cumprida"
          width="max-w-lg"
        />
      )}
      {status === "exigencia" && podeRestritos && (
        <FormDrawerButton
          action={cumprirCaso}
          fields={cumprirFields("exigência")}
          values={{ destino: "analise" }}
          hidden={{ caso_id: casoId, tipo: "exigencia" }}
          title="Exigência cumprida"
          description={descricao}
          label="Exigência cumprida"
          icon="none"
          variant="outline"
          size="sm"
          submitLabel="Confirmar exigência cumprida"
          width="max-w-lg"
        />
      )}
      {status !== "deferido" && (
        <FormDrawerButton
          action={concederCaso}
          fields={[
            { name: "concedido_em", label: "Data da concessão", type: "date", required: true, span: 6 },
            { name: "observacao", label: "Observação (opcional)", type: "textarea", rows: 2, span: 6, placeholder: "Ex.: benefício concedido, DIB 01/12/2026" },
          ]}
          values={{ concedido_em: todayISO() }}
          hidden={{ caso_id: casoId }}
          title="Processo concedido"
          description={`${descricao} — ao confirmar, o processo fica como Concedido e vai para o arquivo.`}
          label="Concedido"
          icon="none"
          variant="outline"
          size="sm"
          submitLabel="Confirmar concessão"
          width="max-w-lg"
        />
      )}
    </>
  );
}
