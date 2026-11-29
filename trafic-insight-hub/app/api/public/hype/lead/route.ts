import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";

// Etapa 370: formulário enviado numa prévia da HYPE. Guarda o lead e volta pra prévia com "recebemos seu pedido".
// (Quando o cliente fechar, o mesmo formulário passa a cair no CRM dele e chamar o lead no WhatsApp — fase 2.)
export async function POST(request: Request) {
  const form = await request.formData();
  const slug = String(form.get("slug") ?? "").trim();
  const voltar = (q: string) => NextResponse.redirect(new URL(`/p/${encodeURIComponent(slug)}${q}#contato`, request.url), 303);
  if (!slug) return NextResponse.json({ error: "Página inválida." }, { status: 400 });
  if (String(form.get("site") ?? "")) return voltar("?enviado=1"); // robô (campo escondido preenchido)

  const nome = String(form.get("nome") ?? "").trim().slice(0, 120);
  const telefone = String(form.get("telefone") ?? "").trim().slice(0, 40);
  const mensagem = String(form.get("mensagem") ?? "").trim().slice(0, 1000);
  if (!nome || telefone.replace(/\D/g, "").length < 10) return voltar("");

  const db = createServiceClient();
  const { data: e } = await db.from("hype_empresas").select("id").eq("slug", slug).maybeSingle();
  if (e) await db.from("hype_previa_leads").insert({ empresa_id: e.id, nome, telefone, mensagem });
  return voltar("?enviado=1");
}
