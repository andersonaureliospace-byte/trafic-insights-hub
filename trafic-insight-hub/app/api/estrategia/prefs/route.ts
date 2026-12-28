import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { SWITCHES_PREF_KEY } from "@/lib/automation-switches";
import { AVISOS_EQUIPE_KEY } from "@/lib/estrategia/avisos-equipe";
import { AUDIT_PREF_KEY } from "@/lib/estrategia/auditorias/config";
import { GESTOR_ERROS_KEY } from "@/lib/estrategia/gestor-erros";

// Etapa 238: preferências do Hub estratégico, guardadas no Supabase (user_ui_prefs) pra valer igual em qualquer navegador.
//   estrategia_ui       = filtros da tela (responsável, período do CPA, ordenação)
//   gestores            = lista de responsáveis (nomes) usada na ficha do cliente e no filtro
//   automation_switches = liga/pausa das automações (lib/automation-switches.ts)
//   offer_flags         = por conta: { exame: bool, promo: bool } — se a conta anuncia EXAME / PROMO (Etapa 242/260)
//   estr_auditorias     = configuração das Auditorias (Etapa 257)
//   contas_sensiveis    = por conta: true — conta sensível, otimizar até as 09h (Etapa 261)
//   gestor_erros        = histórico de erros dos gestores (Etapa 302)
//   notas_clientes      = notas/rascunhos por cliente { [conta]: [{ id, texto, at }] } (Etapa 320)
//   feedback_templates  = textos nomeados para reutilizar em Feedback por print
//   cards_vistos        = contas marcadas como vistas na aba Ontem × hoje { periodo, ids } — zera 00h e 12h (Etapa 311)
//   feedback_contexto_semana = { texto, em } — tópicos do domingo pro Relatório semanal (dez/2026)
//   avisos_equipe       = { de, ate } — pausa programada dos avisos do grupo e dos gestores (24/12/2026)
//   resolver_concluidas = { dia, contas: { [conta]: { motivos, at } } } — concluídas no Resolver agora da Início; vale só no dia
//   feedback_modelos    = texto: feedbacks reais do usuário, modelo de tom pra IA do Feedback por print (Etapa 271)
const KEYS = new Set(["estrategia_ui", "gestores", "offer_flags", SWITCHES_PREF_KEY, AUDIT_PREF_KEY, "contas_sensiveis", "feedback_modelos", "feedback_templates", GESTOR_ERROS_KEY, "cards_vistos", "notas_clientes", "feedback_contexto", "prioridade_hist", "feedback_contexto_semana", "boletim_diario", "resolver_concluidas", AVISOS_EQUIPE_KEY]);

// Etapa 352: gestor — preferências dele mesmo (filtros/cards vistos) ficam no login dele; da carteira do estrategista
// só lê (nunca grava) a lista de gestores, as contas sensíveis, as ofertas e os planos de ação — só das contas dele.
const GESTOR_PROPRIAS = new Set(["estrategia_ui", "cards_vistos", "feedback_templates"]);
const GESTOR_DA_CARTEIRA = new Set(["gestores", "contas_sensiveis", "offer_flags", "notas_clientes"]);

async function gestorGet(key: string) {
  const ctx = await getHubCtx();
  if (!ctx.isGestor) return null;
  if (GESTOR_PROPRIAS.has(key)) {
    const { data } = await ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.access.user.id).eq("pref_key", key).maybeSingle();
    return { value: data?.pref_value ?? null };
  }
  if (!GESTOR_DA_CARTEIRA.has(key)) return { error: "Sem permissão." };
  const { data } = await ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.ownerId).eq("pref_key", key).maybeSingle();
  const v = data?.pref_value as unknown;
  if (key === "gestores") {
    const nome = (ctx.access.gestorName ?? "").trim().toLowerCase();
    const list = Array.isArray(v) ? v : [];
    return { value: list.filter((g) => String(typeof g === "string" ? g : (g as { name?: string })?.name ?? "").trim().toLowerCase() === nome) };
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return { value: Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([id]) => canSee(ctx, id))) };
  }
  return { value: v ?? null };
}

export async function GET(request: Request) {
  try {
    const key = new URL(request.url).searchParams.get("key") ?? "";
    if (!KEYS.has(key)) throw new Error("Preferência desconhecida.");
    const g = await gestorGet(key);
    if (g) return NextResponse.json(g, { status: "error" in g ? 403 : 200 });
    const { supabase, user } = await requireUser();
    const { data, error } = await supabase
      .from("user_ui_prefs")
      .select("pref_value")
      .eq("user_id", user.id)
      .eq("pref_key", key)
      .maybeSingle();
    if (error) throw error;
    return NextResponse.json({ value: data?.pref_value ?? null });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    const body = (await request.json()) as { key?: string; value?: unknown };
    const key = body.key ?? "";
    if (!KEYS.has(key)) throw new Error("Preferência desconhecida.");
    // Etapa 352: gestor só grava as preferências dele mesmo (no login dele)
    const ctx = await getHubCtx();
    if (ctx.isGestor && !GESTOR_PROPRIAS.has(key)) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
    // Etapa 353: liga/pausa e regras das automações são só do master (estrategista configura os destinos em Conexões → Avisos)
    if (user.app_metadata?.hub_role === "estrategista" && (key === SWITCHES_PREF_KEY || key === AUDIT_PREF_KEY))
      return NextResponse.json({ error: "Só o master mexe nas Automações." }, { status: 403 });
    const { error } = await supabase
      .from("user_ui_prefs")
      .upsert({ user_id: user.id, pref_key: key, pref_value: body.value ?? null }, { onConflict: "user_id,pref_key" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
