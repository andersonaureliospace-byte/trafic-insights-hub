import { redirect } from "next/navigation";

// Dez/2026: tela antiga do app no celular — agora tudo fica no Acompanhamento (/m).
export default function Page() {
  redirect("/m");
}
