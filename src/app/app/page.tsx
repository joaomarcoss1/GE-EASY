import { redirect } from "next/navigation";

/** Atalho curto para o app de campo (ge-easy.vercel.app/app). Sem sessão, o middleware leva à entrada do app. */
export default function AtalhoApp() {
  redirect("/campo");
}
