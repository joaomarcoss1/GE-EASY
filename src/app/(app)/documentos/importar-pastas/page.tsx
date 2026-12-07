import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { ImportarPastas } from "@/components/documentos/importar-pastas";

export const metadata: Metadata = { title: "Importar pastas de clientes" };

/** Sobe a pasta de um cliente, ou a pasta com as pastas de vários clientes, de uma vez. */
export default async function ImportarPastasPage() {
  const { empresa } = await requirePermission("clientes.write");
  return (
    <>
      <PageHeader
        eyebrow="Documentos"
        title="Importar pastas de clientes"
        description="Envie de uma vez a pasta com os documentos de um cliente, ou a pasta com as pastas de todos os clientes. O sistema reconhece cada cliente, organiza os documentos por categoria e pula o que já foi enviado."
        actions={<LinkButton href="/documentos" variant="secondary" size="sm">Voltar aos documentos</LinkButton>}
      />
      <Card>
        <CardBody>
          <ImportarPastas empresaId={empresa!.id} />
        </CardBody>
      </Card>
      <ul className="mt-4 space-y-1 text-xs text-muted">
        <li>• A pasta de cada cliente com o nome dele (de preferência com o CPF) é reconhecida sozinha. Se não for, busque o cliente na linha da pasta.</li>
        <li>• Subpastas (RG, Contrato, Provas rurais…) e nomes de arquivos definem a categoria. O que não der para saber vai como “Outros” e pode ser reclassificado na lista de documentos.</li>
        <li>• Contrato e procuração enviados marcam as assinaturas do processo e completam o checklist do cadastro automaticamente.</li>
        <li>• Arquivos aceitos: PDF, Word (DOC, DOCX, RTF, ODT), Excel (XLS, XLSX, ODS), imagens (JPG, PNG, HEIC, WEBP, GIF, BMP, TIFF), TXT e CSV, até 25 MB cada.</li>
      </ul>
    </>
  );
}
