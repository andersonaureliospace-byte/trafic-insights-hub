import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";

// Geração de texto substituída por revisão da mensagem escrita pela pessoa.

export async function POST(request: Request) {
  try {
    await requireUser();
    return NextResponse.json({ error: "A geração automática foi removida. Escreva a mensagem e use Ajustar meu texto." }, { status: 410 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
