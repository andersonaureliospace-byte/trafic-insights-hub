import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { waFetch } from "@/lib/whatsapp/client";
import { appUrl, credsDe, lerConfig } from "@/lib/hype/whatsapp";

// Etapa 371: WhatsApp da prospecção — testar a conexão da instância e ligar o webhook das respostas.
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const { acao } = (await request.json()) as { acao?: "testar" | "webhook" };
    const creds = credsDe(await lerConfig(db, userId));
    if (!creds) throw new Error("Preencha o endereço e o token da instância e salve antes.");
    if (acao === "webhook") {
      const secret = process.env.WHATSAPP_DISPATCH_SECRET;
      if (!secret) throw new Error("WHATSAPP_DISPATCH_SECRET não está configurado na Vercel.");
      const url = `${appUrl()}/api/public/hype/webhook?s=${encodeURIComponent(secret)}`;
      await waFetch(creds, "/webhook", {
        method: "POST",
        body: JSON.stringify({ enabled: true, url, events: ["messages"], excludeMessages: ["wasSentByApi", "isGroupYes"] }),
      });
      return NextResponse.json({ ok: true, mensagem: "Webhook ligado: as respostas das empresas já chegam no Hub." });
    }
    const json = await waFetch<Record<string, unknown>>(creds, "/instance/status");
    const inst = (json?.instance ?? json) as Record<string, unknown> | undefined;
    const status = String(inst?.status ?? json?.status ?? "unknown");
    const conectado = status === "connected" || status === "open";
    return NextResponse.json({ ok: conectado, mensagem: conectado ? "WhatsApp conectado ✔" : `Instância respondeu, mas está "${status}". Conecte o número no painel da Uazapi.` });
  } catch (e) {
    return hypeError(e);
  }
}
