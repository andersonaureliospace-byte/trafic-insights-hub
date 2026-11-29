// Etapa 376: avisos de tráfego da HYPE no seu WhatsApp — de hora em hora (08h–20h), contas do Meta e do Google.
// Avisa só problema de saldo/pagamento/entrega (não CPA nem ritmo), não repete o mesmo aviso e manda "resolvido".

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendText } from "@/lib/whatsapp/client";
import { getUserMetaToken } from "@/lib/current-user";
import { waDigits } from "@/lib/hype/slug";
import { credsDe, lerConfig } from "@/lib/hype/whatsapp";
import { CONTA_CAMPOS, painelGoogle, painelMeta, type ContaAds, type Linha } from "@/lib/hype/trafego";

const IMPORTA = /saldo|pagamento|desabilitada|suspensa|cancelada|car[eê]ncia|liquida|sem gasto|parou|impress|script|sem acesso|encerra|risco/i;

export async function tickAlertasTrafego(db: SupabaseClient, userId: string): Promise<Record<string, unknown>> {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }).format(new Date()));
  if (hora < 8 || hora >= 20) return { pulou: "fora do horário" };
  const cfg = await lerConfig(db, userId);
  const { data: c0 } = await db.from("hype_config").select("alertas_trafego_em").eq("user_id", userId).maybeSingle();
  if (c0?.alertas_trafego_em && Date.now() - Date.parse(c0.alertas_trafego_em) < 55 * 60_000) return { pulou: "conferido há menos de 1h" };
  await db.from("hype_config").upsert({ user_id: userId, alertas_trafego_em: new Date().toISOString() }, { onConflict: "user_id" });

  const creds = credsDe(cfg);
  const meu = waDigits(cfg.meu_whatsapp);
  const { data } = await db.from("hype_contas_ads").select(CONTA_CAMPOS).eq("user_id", userId).eq("ativo", true);
  const contas = (data ?? []) as ContaAds[];
  if (!contas.length) return { contas: 0 };

  const linhas: Array<Linha & { plataforma: "meta" | "google" }> = [];
  const google = contas.filter((c) => c.plataforma === "google");
  const meta = contas.filter((c) => c.plataforma === "meta");
  linhas.push(...painelGoogle(google).map((l) => ({ ...l, plataforma: "google" as const })));
  if (meta.length) {
    try {
      const token = await getUserMetaToken(db as never, userId);
      linhas.push(...(await painelMeta(token, meta)).map((l) => ({ ...l, plataforma: "meta" as const })));
    } catch {
      /* sem token: segue só com o Google */
    }
  }

  const novos: string[] = [];
  const resolvidos: string[] = [];
  for (const l of linhas) {
    const conta = contas.find((c) => c.id === l.id)!;
    const problemas = l.alertas.filter((a) => IMPORTA.test(a));
    const assinatura = problemas.slice().sort().join(" | ");
    const antes = conta.alerta_assinatura ?? "";
    const vencido = conta.alerta_enviado_em && Date.now() - Date.parse(conta.alerta_enviado_em) > 24 * 3600_000; // relembra 1x por dia
    const nome = `${l.cliente || l.nome} (${l.plataforma === "meta" ? "Meta" : "Google"})`;
    if (assinatura && (assinatura !== antes || vencido)) {
      novos.push(`🔴 *${nome}*\n${problemas.map((p) => `• ${p}`).join("\n")}`);
      await db.from("hype_contas_ads").update({ alerta_assinatura: assinatura, alerta_enviado_em: new Date().toISOString() }).eq("id", l.id);
    } else if (!assinatura && antes) {
      resolvidos.push(`✅ ${nome}: voltou ao normal`);
      await db.from("hype_contas_ads").update({ alerta_assinatura: null, alerta_enviado_em: null }).eq("id", l.id);
    }
  }

  if ((novos.length || resolvidos.length) && creds && meu) {
    const texto = [novos.length ? `⚠ *Tráfego HYPE — atenção*\n\n${novos.join("\n\n")}` : "", resolvidos.join("\n")].filter(Boolean).join("\n\n");
    await sendText(creds, meu, texto).catch(() => {});
  }
  return { contas: linhas.length, novos: novos.length, resolvidos: resolvidos.length, avisou: !!(creds && meu) };
}
