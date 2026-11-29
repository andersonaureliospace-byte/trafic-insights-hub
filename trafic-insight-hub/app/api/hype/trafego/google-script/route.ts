import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { appUrl } from "@/lib/hype/whatsapp";
import { scriptGoogle } from "@/lib/hype/google-script";

// Etapa 375: devolve o script do Google Ads já com o endereço do Hub (com o segredo) — só pro master.
export async function GET() {
  try {
    await requireMaster();
    const secret = process.env.WHATSAPP_DISPATCH_SECRET;
    if (!secret) throw new Error("WHATSAPP_DISPATCH_SECRET não está configurado na Vercel.");
    return NextResponse.json({ script: scriptGoogle(`${appUrl()}/api/public/hype/google-ads?s=${encodeURIComponent(secret)}`) });
  } catch (e) {
    return hypeError(e);
  }
}
