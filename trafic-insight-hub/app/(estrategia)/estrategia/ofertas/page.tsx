import { redirect } from "next/navigation";
import { OfertasPage } from "@/components/estrategia/ofertas-page";
import { getAccess } from "@/lib/access";

export default async function Page() {
  if ((await getAccess()).role === "gestor") redirect("/estrategia/trafego");
  return <OfertasPage />;
}
