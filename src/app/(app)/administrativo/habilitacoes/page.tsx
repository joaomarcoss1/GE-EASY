import { redirect } from "next/navigation";
import { todayISO } from "@/lib/format";

/** A antiga tela "Habilitações por mês" virou o filtro "Habilitação" de Processos dos clientes. */
export default function HabilitacoesPage() {
  redirect(`/administrativo/processos?habilitado=${todayISO().slice(0, 7)}`);
}
