import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { marcadoresFaltando } from "@/lib/hype/render";

// Etapa 370: modelos de página por nicho (HTML feito no ChatGPT, com marcadores).
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const { data, error } = await db.from("hype_modelos").select("id, nicho, html, updated_at").eq("user_id", userId).order("nicho");
    if (error) throw error;
    return NextResponse.json({ modelos: data ?? [] });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PUT(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const body = (await request.json()) as { nicho?: string; html?: string };
    const nicho = String(body.nicho ?? "").trim();
    const html = String(body.html ?? "").trim();
    if (!nicho) throw new Error("Informe o nicho.");
    if (!html) throw new Error("Cole o HTML do modelo.");
    const faltando = marcadoresFaltando(html);
    if (faltando.length) throw new Error(`Faltam marcadores obrigatórios: ${faltando.map((k) => `{{${k}}}`).join(", ")}`);
    const { error } = await db
      .from("hype_modelos")
      .upsert({ user_id: userId, nicho, html, updated_at: new Date().toISOString() }, { onConflict: "user_id,nicho" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}

export async function DELETE(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const nicho = new URL(request.url).searchParams.get("nicho") ?? "";
    const { error } = await db.from("hype_modelos").delete().eq("user_id", userId).eq("nicho", nicho);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
