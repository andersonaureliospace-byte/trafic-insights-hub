import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { waFetch } from "@/lib/whatsapp/client";
import { appUrl } from "@/lib/hype/whatsapp";
import { credsCliente } from "@/lib/hype/clientes";

// Etapa 372: WhatsApp de um cliente — testar a instância e ligar o webhook (respostas dos leads + palavra-chave).
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const { id, acao } = (await request.json()) as { id?: string; acao?: "testar" | "webhook" };
    const { data: c } = await db.from("hype_clientes").select("id, uazapi_url, uazapi_token").eq("id", id ?? "").eq("user_id", userId).maybeSingle();
    const creds = c ? credsCliente(c) : null;
    if (!c || !creds) throw new Error("Preencha o endereço e o token da instância do cliente e salve antes.");
    if (acao === "webhook") {
      const secret = process.env.WHATSAPP_DISPATCH_SECRET;
      if (!secret) throw new Error("WHATSAPP_DISPATCH_SECRET não está configurado na Vercel.");
      const url = `${appUrl()}/api/public/hype/cliente-webhook?c=${c.id}&s=${encodeURIComponent(secret)}`;
      // Aqui NÃO exclui as mensagens enviadas pelo celular: é por elas que a palavra-chave chega.
      await waFetch(creds, "/webhook", { method: "POST", body: JSON.stringify({ enabled: true, url, events: ["messages"], excludeMessages: ["wasSentByApi", "isGroupYes"] }) });
      return NextResponse.json({ ok: true, mensagem: "Webhook ligado: respostas e palavra-chave já chegam no Hub." });
    }
    const json = await waFetch<Record<string, unknown>>(creds, "/instance/status");
    const inst = (json?.instance ?? json) as Record<string, unknown> | undefined;
    const status = String(inst?.status ?? json?.status ?? "unknown");
    const ok = status === "connected" || status === "open";
    return NextResponse.json({ ok, mensagem: ok ? "WhatsApp do cliente conectado ✔" : `Instância respondeu, mas está "${status}". Conecte o número no painel da Uazapi.` });
  } catch (e) {
    return hypeError(e);
  }
}
