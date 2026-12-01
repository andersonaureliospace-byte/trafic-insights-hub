import { redirect } from "next/navigation";

// Dez/2026: endereço antigo — a Análise agora fica em Configurações → Análise.
export default function AnalisePerformancePage() {
  redirect("/estrategia/configuracoes/analise");
}
