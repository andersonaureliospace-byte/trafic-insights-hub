import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { dadosDoLink, salvarPeloLink } from "@/lib/estrategia/adesao-link";

// Dez/2026: Adesão pelo link externo (sem login). O token diz de quem é a carteira.
export const maxDuration = 30;
type P = { params: Promise<{ token: string }> };
const INVALIDO = NextResponse.json.bind(null, { error: "Link inválido. Peça um novo pro seu estrategista." }, { status: 404 });

export async function GET(_: Request, { params }: P) {
  try {
    const d = await dadosDoLink(createServiceClient(), (await params).token);
    return d ? NextResponse.json(d, { headers: { "Cache-Control": "no-store" } }) : INVALIDO();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request, { params }: P) {
  try {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return (await salvarPeloLink(createServiceClient(), (await params).token, b)) ? NextResponse.json({ ok: true }) : INVALIDO();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
