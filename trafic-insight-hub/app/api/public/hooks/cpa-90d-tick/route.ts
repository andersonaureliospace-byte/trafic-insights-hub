import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { runCpa90d } from "@/lib/meta/cpa-90d";
import { withRunLog } from "@/lib/automation-runs";

// Etapa 356: CPA médio dos últimos 90 dias (ficha do cliente). n8n: dia 1 de cada mês, 04h00/04h10/04h20/04h30 — cada
// chamada continua de onde a anterior parou. Corpo opcional { "force": true } recalcula todas as contas.
// Protegido por WHATSAPP_DISPATCH_SECRET.
export const maxDuration = 60;

export const POST = withRunLog("cpa-90d", async (request: Request) => {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { force?: boolean };
  const deadlineMs = Date.now() + 45_000;

  const supabase = createServiceClient();
  const { data: creds, error: credsErr } = await supabase.from("user_meta_credentials").select("user_id, access_token").not("access_token", "is", null);
  if (credsErr) return NextResponse.json({ error: credsErr.message }, { status: 500 });

  const results: Array<Record<string, unknown>> = [];
  for (const cred of creds ?? []) {
    const token = cred.access_token as string;
    if (!token || Date.now() > deadlineMs) continue;
    try {
      const r = await runCpa90d(supabase, cred.user_id as string, token, { deadlineMs, force: body.force === true });
      results.push({ userId: cred.user_id, ...r });
    } catch (e) {
      results.push({ userId: cred.user_id, error: (e as Error).message });
    }
  }
  return NextResponse.json({ processed: results.length, results });
});
