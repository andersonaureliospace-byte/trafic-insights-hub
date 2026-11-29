import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAccess } from "@/lib/access";
import { HypeShell } from "@/components/hype/shell";

// Etapa 370: área HYPE (prospecção de sites) — só o master entra.
export default async function HypeLayout({ children }: { children: ReactNode }) {
  let email: string | null = null;
  try {
    const a = await getAccess();
    if (a.role !== "master") redirect("/estrategia/trafego");
    email = a.email;
  } catch (e) {
    if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
    redirect("/login");
  }
  return <HypeShell email={email}>{children}</HypeShell>;
}
