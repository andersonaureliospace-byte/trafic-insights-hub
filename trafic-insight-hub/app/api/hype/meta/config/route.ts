import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, ler, lerMetaConfig, listar } from "@/lib/hype/meta-api";

export const maxDuration = 30;

// Etapa 379: chave do app e pente fino diário. A chave nunca volta pro navegador (só se está preenchida).
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const c = await lerMetaConfig(db, userId);
    if (!c) return NextResponse.json({ sem_sql: true });
    const { app_secret, ...resto } = c;
    return NextResponse.json({ ...resto, tem_secret: !!app_secret });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PUT(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as Record<string, unknown>;
    const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
    if (typeof b.app_secret === "string") row.app_secret = b.app_secret.trim();
    if (b.pente_fino_grupo !== undefined) {
      const g = String(b.pente_fino_grupo ?? "").trim();
      if (g && !g.endsWith("@g.us")) throw new Error("O grupo do pente fino é inválido.");
      row.pente_fino_grupo = g;
    }
    for (const k of ["pente_fino_ativo", "pente_fino_pessoal"]) if (b[k] !== undefined) row[k] = !!b[k];
    for (const k of ["saldo_minimo", "saldo_dias", "gasto_alerta"]) if (b[k] !== undefined) row[k] = Math.max(0, Number(b[k]) || 0);
    const { error } = await db.from("hype_meta_config").upsert(row, { onConflict: "user_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}

// Testar o token salvo: quem é e o que falta de permissão (meta.py testar).
export async function POST() {
  try {
    const { db, userId } = await requireMaster();
    const cred = await credHype(db, userId);
    const eu = await ler<{ name?: string }>(cred, "me", { fields: "name" });
    const perms = await listar<{ permission: string; status: string }>(cred, "me/permissions").catch(() => null);
    const tem = new Set((perms ?? []).filter((p) => p.status === "granted").map((p) => p.permission));
    const falta = perms ? ["ads_read", "ads_management", "business_management", "pages_show_list", "pages_read_engagement", "instagram_basic", "instagram_manage_insights"].filter((p) => !tem.has(p)) : [];
    return NextResponse.json({ ok: !falta.length, mensagem: `Token OK (${eu.name ?? "usuário do sistema"}).${falta.length ? ` Faltam permissões: ${falta.join(", ")}.` : ""}` });
  } catch (e) {
    return hypeError(e);
  }
}
