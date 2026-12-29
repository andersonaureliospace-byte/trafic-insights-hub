import { NextResponse, after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { tick } from "@/lib/hype/whatsapp";
import { tickClientes } from "@/lib/hype/clientes";
import { tickFinanceiro } from "@/lib/hype/financeiro";
import { tickAlertasTrafego } from "@/lib/hype/alertas-trafego";
import { tickPenteFino } from "@/lib/hype/pente-fino";

export const maxDuration = 60;

// Etapa 371: batida da HYPE — o n8n chama a cada 2 min. Manda no máximo uma mensagem por batida
// (follow-up vencido ou a próxima da fila), dentro do horário, do limite do dia e do intervalo aleatório.
export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret || request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const userId = await getMasterId();
    if (!userId) throw new Error("Master não encontrado.");
    const db = createServiceClient();
    // Etapa 379: pente fino das 8h — roda depois da resposta, pra não atrasar os envios da prospecção
    after(() => tickPenteFino(db, userId).catch((e: Error) => console.error("pente fino HYPE", e.message)));
    // Etapa 372: primeiro os clientes (follow-up de 15 min e avaliações), depois a prospecção.
    const clientes = await tickClientes(db, userId).catch((e: Error) => ({ erro: e.message }));
    const financeiro = await tickFinanceiro(db, userId).catch((e: Error) => ({ erro: e.message }));
    const trafego = await tickAlertasTrafego(db, userId).catch((e: Error) => ({ erro: e.message }));
    return NextResponse.json({ ...(await tick(db, userId)), clientes, financeiro, trafego });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
