// Etapa 379: pente fino diário da HYPE (antes: Agendador de Tarefas do Windows, só com o PC ligado). O n8n já chama o
// hype-tick a cada 2 min; a primeira batida depois das 8h manda a mensagem no grupo de Alertas e no WhatsApp pessoal.

import type { SupabaseClient } from "@supabase/supabase-js";
import { todayBrt } from "@/lib/meta/daily-range";
import { getWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText, type WhatsappCreds } from "@/lib/whatsapp/client";
import { waDigits } from "@/lib/hype/slug";
import { credsDe, lerConfig } from "@/lib/hype/whatsapp";
import { credHypeOuNull, lerMetaConfig, type MetaConfig } from "@/lib/hype/meta-api";
import { rodarPenteFino } from "@/lib/hype/meta-contas";
import { horaBR } from "@/lib/hype/trafego";

// WhatsApp do Hub (o que está nos grupos); se não estiver configurado, usa o da HYPE.
export async function whatsappDoHub(db: SupabaseClient, userId: string): Promise<WhatsappCreds> {
  const inst = await getWhatsappInstance(db as never, userId);
  if (inst?.api_url && inst.token) return { api_url: inst.api_url, token: inst.token };
  const c = credsDe(await lerConfig(db, userId));
  if (!c) throw new Error("Nenhum WhatsApp configurado (Conexões ou Configurações da HYPE).");
  return c;
}

export async function enviarPenteFino(db: SupabaseClient, userId: string, cfg: MetaConfig, texto: string): Promise<{ ok: boolean; resultado: string }> {
  const partes: string[] = [];
  let ok = true;
  const tentar = async (nome: string, f: () => Promise<void>) => {
    try {
      await f();
      partes.push(`${nome}: enviado`);
    } catch (e) {
      ok = false;
      partes.push(`${nome}: não enviou (${(e as Error).message.slice(0, 140)})`);
    }
  };
  if (cfg.pente_fino_grupo) await tentar("grupo", async () => sendText(await whatsappDoHub(db, userId), cfg.pente_fino_grupo, texto));
  if (cfg.pente_fino_pessoal) {
    await tentar("seu WhatsApp", async () => {
      const c = await lerConfig(db, userId);
      const meu = waDigits(c.meu_whatsapp);
      if (!meu) throw new Error("preencha Seu WhatsApp pessoal nas Configurações");
      const hype = credsDe(c);
      const enviarPeloHub = async () => sendText(await whatsappDoHub(db, userId), meu, texto);
      if (!hype) return enviarPeloHub();
      await sendText(hype, meu, texto).catch(enviarPeloHub);
    });
  }
  if (!partes.length) return { ok: false, resultado: "Nenhum destino ligado nas Configurações." };
  const resultado = partes.join(" · ");
  await db.from("hype_meta_config").update({ pente_fino_resultado: resultado }).eq("user_id", userId);
  return { ok, resultado };
}

export async function tickPenteFino(db: SupabaseClient, userId: string): Promise<void> {
  const h = horaBR();
  if (h < 8 || h >= 12) return;
  const cfg = await lerMetaConfig(db, userId);
  if (!cfg?.pente_fino_ativo || (!cfg.pente_fino_grupo && !cfg.pente_fino_pessoal)) return;
  const hoje = todayBrt();
  if (cfg.pente_fino_dia && cfg.pente_fino_dia >= hoje) return;
  const cred = await credHypeOuNull(db, userId);
  if (!cred) return;
  const { count } = await db.from("hype_contas_ads").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("plataforma", "meta").eq("ativo", true);
  if (!count) return;
  // Trava antes de rodar: só uma batida consegue marcar o dia, então nunca sai duas vezes.
  const { data: minha } = await db.from("hype_meta_config").update({ pente_fino_dia: hoje, pente_fino_resultado: "rodando…" }).eq("user_id", userId).or(`pente_fino_dia.is.null,pente_fino_dia.lt.${hoje}`).select("user_id");
  if (!minha?.length) return;
  try {
    const { texto } = await rodarPenteFino(db, userId, cred, cfg);
    await enviarPenteFino(db, userId, cfg, texto);
  } catch (e) {
    await enviarPenteFino(db, userId, cfg, `*Pente fino HYPE*: não consegui ler as contas (${(e as Error).message}).`);
  }
}
