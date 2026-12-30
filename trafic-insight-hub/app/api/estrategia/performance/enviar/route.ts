import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { loadGestorNumbers } from "@/lib/estrategia/auditorias/gestores";
import { RESULTADO_PREFIX, TOKEN_RE, limparResultado, mensagemResultado, type ResultadoSalvo } from "@/lib/estrategia/resultado-gestor";
import { sendText } from "@/lib/whatsapp/client";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";

// Dez/2026: Análise de performance → "Enviar pros gestores" (só o master, só no clique).
//   POST { acao: "preparar", itens: [resultado] }      → cria o link de cada gestor e devolve o texto pronto. Não envia nada.
//   POST { acao: "enviar", itens: [{ token, texto }] } → manda no WhatsApp de cada gestor. Cada link sai uma vez só.
export const maxDuration = 60;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const origem = () => (process.env.NEXT_PUBLIC_APP_URL || "https://trafic-insight-hub.vercel.app").replace(/\/+$/, "");

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.access.role !== "master") return NextResponse.json({ error: "Só o master envia o resultado." }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { acao?: string; itens?: unknown };
    const itens = (Array.isArray(body.itens) ? body.itens : []).slice(0, 20);
    if (!itens.length) throw new Error("Escolha pelo menos um gestor.");
    const numeros = await loadGestorNumbers(ctx.db, ctx.ownerId);
    const numeroDe = (g: string) => numeros.get(g.trim().toLowerCase()) ?? null;

    if (body.acao === "preparar") {
      const { data: antigos, error: e0 } = await ctx.db.from("user_ui_prefs").select("pref_key, pref_value").eq("user_id", ctx.ownerId).like("pref_key", `${RESULTADO_PREFIX}%`);
      if (e0) throw new Error(e0.message);
      const linhas = (antigos ?? []) as Array<{ pref_key: string; pref_value: ResultadoSalvo }>;
      const out = [];
      for (const x of itens) {
        const r = limparResultado(x);
        const iguais = linhas.filter((l) => l.pref_value?.gestor === r.gestor && l.pref_value?.mes === r.mes);
        // link que ainda não foi enviado é reaproveitado; o que já foi fica como estava
        const key = iguais.find((l) => !l.pref_value.enviadoEm)?.pref_key ?? `${RESULTADO_PREFIX}${randomBytes(24).toString("base64url")}`;
        const salvo: ResultadoSalvo = { ...r, criadoEm: new Date().toISOString(), enviadoEm: null };
        const { error } = await ctx.db.from("user_ui_prefs").upsert({ user_id: ctx.ownerId, pref_key: key, pref_value: salvo }, { onConflict: "user_id,pref_key" });
        if (error) throw new Error(error.message);
        const token = key.slice(RESULTADO_PREFIX.length);
        const url = `${origem()}/resultado/${token}`;
        const enviados = iguais.map((l) => l.pref_value.enviadoEm).filter((v): v is string => !!v).sort();
        out.push({ gestor: r.gestor, token, url, texto: mensagemResultado(r, url), numeroFinal: numeroDe(r.gestor)?.slice(-4) ?? null, ultimoEnvio: enviados.at(-1) ?? null });
      }
      return NextResponse.json({ itens: out });
    }

    if (body.acao === "enviar") {
      const inst = await requireWhatsappInstance(ctx.db as never, ctx.ownerId);
      const creds = { api_url: inst.api_url, token: inst.token };
      const resultados: Array<{ token: string; ok: boolean; erro?: string }> = [];
      let primeiro = true;
      for (const x of itens as Array<{ token?: string; texto?: string }>) {
        const token = String(x.token ?? "");
        try {
          if (!TOKEN_RE.test(token)) throw new Error("Link inválido.");
          const texto = String(x.texto ?? "").trim().slice(0, 4000);
          if (!texto) throw new Error("A mensagem está vazia.");
          const key = `${RESULTADO_PREFIX}${token}`;
          const { data, error } = await ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.ownerId).eq("pref_key", key).maybeSingle();
          if (error) throw new Error(error.message);
          const r = data?.pref_value as ResultadoSalvo | undefined;
          if (!r) throw new Error("Link não encontrado. Feche e abra de novo.");
          if (r.enviadoEm) throw new Error("Já foi enviado. Feche e abra de novo pra reenviar.");
          const numero = numeroDe(r.gestor);
          if (!numero) throw new Error("Sem WhatsApp cadastrado em Gestores.");
          if (!primeiro) await sleep(2000);
          primeiro = false;
          await sendText(creds, numero, texto);
          resultados.push({ token, ok: true });
          const { error: eUp } = await ctx.db.from("user_ui_prefs").update({ pref_value: { ...r, enviadoEm: new Date().toISOString(), texto } }).eq("user_id", ctx.ownerId).eq("pref_key", key);
          if (eUp) console.error("resultado-gestor: marcar enviado", eUp.message);
        } catch (e) {
          resultados.push({ token, ok: false, erro: (e as Error).message.slice(0, 200) });
        }
      }
      return NextResponse.json({ resultados });
    }
    throw new Error("Ação inválida.");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
