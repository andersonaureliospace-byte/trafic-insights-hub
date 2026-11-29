import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { CLIENTE_CAMPOS, receberLeadSite, siteNoAr, type Cliente } from "@/lib/hype/clientes";

// Etapa 370: formulário enviado numa prévia da HYPE. Guarda o lead e volta pra prévia com "recebemos seu pedido".
export async function POST(request: Request) {
  const form = await request.formData();
  const slug = String(form.get("slug") ?? "").trim();
  // Etapa 373: site publicado na Cloudflare manda "voltar" (https://dominio-do-cliente/) — só aceita https sem caminho estranho.
  const voltarCampo = String(form.get("voltar") ?? "");
  const voltarExterno = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/$/i.test(voltarCampo) ? voltarCampo : "";
  const voltar = (q: string) =>
    NextResponse.redirect(voltarExterno ? `${voltarExterno}${q}#contato` : new URL(`/p/${encodeURIComponent(slug)}${q}#contato`, request.url), 303);
  if (!slug) return NextResponse.json({ error: "Página inválida." }, { status: 400 });
  if (String(form.get("site") ?? "")) return voltar("?enviado=1"); // robô (campo escondido preenchido)

  const nome = String(form.get("nome") ?? "").trim().slice(0, 120);
  const telefone = String(form.get("telefone") ?? "").trim().slice(0, 40);
  const mensagem = String(form.get("mensagem") ?? "").trim().slice(0, 1000);
  if (!nome || telefone.replace(/\D/g, "").length < 10) return voltar("");

  const db = createServiceClient();
  const { data: e } = await db.from("hype_empresas").select("id").eq("slug", slug).maybeSingle();
  if (!e) return voltar("");
  // Etapa 372: site de cliente → lead no CRM dele + chamado na hora pelo WhatsApp dele. Prévia → fica com a HYPE.
  const { data: c } = await db.from("hype_clientes").select(CLIENTE_CAMPOS).eq("empresa_id", e.id).maybeSingle();
  if (c && siteNoAr(c as Cliente)) {
    try {
      await receberLeadSite(db, c as Cliente, { nome, telefone, mensagem });
    } catch {
      /* o lead não se perde: cai na lista da prévia */
      await db.from("hype_previa_leads").insert({ empresa_id: e.id, nome, telefone, mensagem });
    }
  } else {
    await db.from("hype_previa_leads").insert({ empresa_id: e.id, nome, telefone, mensagem });
  }
  return voltar("?enviado=1");
}
