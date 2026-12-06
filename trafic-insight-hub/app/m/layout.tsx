import type { ReactNode } from "react";
import { PriorityLabelsProvider } from "@/lib/priority-context";

// Dez/2026: app no celular — Acompanhamento do Hub estratégico em cards (app/m/page.tsx).
// As telas rápidas antigas (Alertas, Clientes, Conjuntos, out/2026) saíram. Login: o proxy.ts manda pra /login.
export default function MobileLayout({ children }: { children: ReactNode }) {
  return <PriorityLabelsProvider>{children}</PriorityLabelsProvider>;
}
