import { redirect } from "next/navigation";
import { getAccess } from "@/lib/access";
import { PerformancePage } from "@/components/estrategia/performance-page";

export default async function AnalisePerformancePage() {
  const access = await getAccess().catch(() => null);
  if (!access) redirect("/login");
  if (access.role !== "master") redirect("/estrategia/trafego");
  return <PerformancePage />;
}
