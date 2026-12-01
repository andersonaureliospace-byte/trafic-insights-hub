import { redirect } from "next/navigation";
import { getAccess } from "@/lib/access";
import { PerformancePage } from "@/components/estrategia/performance-page";

// Dez/2026: a Análise de performance saiu do menu do topo e foi pra Configurações → Análise (só o master).
export default async function AnaliseConfigPage() {
  const access = await getAccess().catch(() => null);
  if (!access) redirect("/login");
  if (access.role !== "master") redirect("/estrategia/trafego");
  return <PerformancePage />;
}
