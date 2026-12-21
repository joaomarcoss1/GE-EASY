import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { protegerApi } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { registrarAcesso } from "@/lib/actions/utils";
import { carregarLinhaDoTempo } from "@/lib/linha-do-tempo";
import { gerarPdfLinhaDoTempo } from "@/lib/linha-do-tempo/pdf";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PDF "Linha do tempo do processo": dados do cliente e do processo e todas as datas, em ordem (o RLS decide o acesso). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  const bloqueio = await protegerApi(session);
  if (bloqueio) return bloqueio;
  if (!session || !can(session.profile, "clientes.view")) return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Processo inválido" }, { status: 400 });

  const supabase = await createClient();
  const { data: permitido } = await supabase.rpc("rate_limit", { p_acao: "linha_do_tempo", p_max: 60, p_janela_seg: 3600 });
  if (permitido !== true) return NextResponse.json({ error: "Muitos documentos em pouco tempo." }, { status: 429 });

  const dados = await carregarLinhaDoTempo(id, session.empresa?.nome ?? "", session.profile.full_name || session.profile.email);
  if (!dados) return NextResponse.json({ error: "Processo não encontrado" }, { status: 404 });
  const pdf = await gerarPdfLinhaDoTempo(dados);
  await registrarAcesso("EXPORTACAO", "cliente_casos", id, { documento: "linha_do_tempo", eventos: dados.eventos.length });

  const slug = dados.cliente.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="linha-do-tempo-${slug}.pdf"`, "Cache-Control": "no-store" },
  });
}
