import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { runNamingAudit } from "@/lib/naming/scan";
import { withRunLog } from "@/lib/automation-runs";

// Etapa 353: auditoria de nomenclatura dos NOVOS (n8n: 06h, 09h, 12h, 15h e 17h). Lê as campanhas, conjuntos e criativos
// ligados das contas IVS do Hub e grava em naming_pending o que foi criado depois que a auditoria foi ligada e está fora
// do padrão — o gestor responsável vê no popup e aprova. Não renomeia nada sozinha. Protegido por WHATSAPP_DISPATCH_SECRET.
export const maxDuration = 60;

export const POST = withRunLog("naming-audit", async (request: Request) => {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const supabase = createServiceClient();
  const { data: creds, error: credsErr } = await supabase.from("user_meta_credentials").select("user_id, access_token").not("access_token", "is", null);
  if (credsErr) return NextResponse.json({ error: credsErr.message }, { status: 500 });

  const results: Array<Record<string, unknown>> = [];
  for (const cred of creds ?? []) {
    const token = cred.access_token as string;
    if (!token) continue;
    try {
      const r = await runNamingAudit(supabase, cred.user_id as string, token);
      results.push({ userId: cred.user_id, ...r });
    } catch (e) {
      results.push({ userId: cred.user_id, error: (e as Error).message });
    }
  }
  return NextResponse.json({ processed: results.length, results });
});
