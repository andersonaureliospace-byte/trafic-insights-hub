import { NextResponse, after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { listOwners } from "@/lib/master";
import { enviarRotinaClientes } from "@/lib/estrategia/rotina-clientes/enviar";

// Compatibilidade com o n8n antigo: geração automática está desativada; envio continua manual no Hub.
// A rota é protegida pelo WHATSAPP_DISPATCH_SECRET.
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const started = Date.now();
  const body = (await request.json().catch(() => ({}))) as { acao?: string; userId?: string; diaSemana?: number; exemplos?: boolean; forcar?: boolean };
  const db = createServiceClient();
  const owners = await listOwners(db);
  const alvo = typeof body.userId === "string" ? owners.filter((o) => o === body.userId) : owners;
  const origin = new URL(request.url).origin;

  try {
    if (body.acao === "gerar") {
      // Compatibilidade com o fluxo antigo do n8n: a geração automática foi desativada.
      return NextResponse.json({ ok: true, disabled: true, reason: "manual_text_only" });
    }

    if (body.acao === "simular") {
      return NextResponse.json({ ok: true, disabled: true, reason: "manual_text_only" });
    }

    if (body.acao === "enviar") {
      // Etapa 359: a Rotina da manhã não sai mais sozinha — cada mensagem espera o clique em "Enviar" no card
      // (Feedback → Programados). O n8n pode continuar chamando: não manda nada.
      if (!body.forcar) return NextResponse.json({ ok: true, manual: true, enviados: 0 });
      const resultados: Array<Record<string, unknown>> = [];
      const continuar: string[] = [];
      for (const id of alvo) {
        const r = await enviarRotinaClientes(db, id, { deadlineMs: started + 55_000 });
        resultados.push({ userId: id, ...r });
        if (r.restantes > 0) continuar.push(id);
        if (Date.now() > started + 45_000) break;
      }
      // o que sobrou continua numa nova chamada (uma por estrategista)
      const pendentes = [...new Set([...continuar, ...alvo.filter((id) => !resultados.some((x) => x.userId === id))])];
      if (pendentes.length) {
        after(async () => {
          for (const id of pendentes) {
            await fetch(`${origin}/api/public/hooks/rotina-clientes-tick`, {
              method: "POST",
              headers: { "x-webhook-secret": secret, "Content-Type": "application/json" },
              body: JSON.stringify({ acao: "enviar", userId: id, forcar: true }),
              signal: AbortSignal.timeout(4000),
            }).catch(() => {});
          }
        });
      }
      return NextResponse.json({ ok: true, resultados, continua: pendentes.length });
    }

    return NextResponse.json({ error: 'Informe { "acao": "gerar" } ou { "acao": "enviar" }.' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
