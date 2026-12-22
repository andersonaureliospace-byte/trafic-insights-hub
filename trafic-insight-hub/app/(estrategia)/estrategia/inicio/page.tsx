import { redirect } from "next/navigation";
import { getAccess } from "@/lib/access";
import { InicioPage } from "@/components/estrategia/inicio-page";

// Dez/2026: tela inicial do estrategista (resumo da carteira). Gestor continua entrando direto no Acompanhamento.
export default async function Inicio() {
  if ((await getAccess()).role === "gestor") redirect("/estrategia/trafego");
  return <InicioPage />;
}
