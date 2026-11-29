import { NextResponse } from "next/server";
import { getAccess } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";

// Etapa 370: tudo da HYPE é só do master (Anderson). Estrategista e gestor não entram — nem na tela, nem na API.
export async function requireMaster() {
  const access = await getAccess();
  if (access.role !== "master") throw new Error("SO_MASTER");
  const db = await createClient();
  return { db, userId: access.user.id };
}

export function hypeError(e: unknown) {
  const msg = (e as Error)?.message ?? "Erro inesperado.";
  if (msg === "SO_MASTER") return NextResponse.json({ error: "Só o master acessa a HYPE." }, { status: 403 });
  if (msg === "UNAUTHENTICATED") return NextResponse.json({ error: "Faça login de novo." }, { status: 401 });
  return NextResponse.json({ error: msg }, { status: 400 });
}
