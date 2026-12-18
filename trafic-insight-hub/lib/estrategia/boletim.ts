// Dez/2026 (18/12): "Boletim diário" — às 08h, de segunda a sábado, manda no GRUPO DO CLIENTE as conversas iniciadas e o
// custo por conversa do dia anterior. Na segunda vai um boletim só somando sábado e domingo.
//   • Só os clientes com a chave "Boletim diário" ligada na ficha (pref "boletim_diario": { contaId: true }).
//   • Cliente com WhatsApp 2 na ficha sai separado: campanha com EXAME / EXAMES / CLINICA no nome = Clínica; o resto = o
//     nome do cliente (ex.: IVS X); e o total no fim.
//   • Campanhas de VAGA ficam de fora. Só entram campanhas que geram conversa/lead (tráfego pro perfil, alcance etc. não
//     entram nem no custo).
//   • 1 pedido à Meta por cliente. O que não couber na batida das 08h sai na das 08h15 (não manda 2x no mesmo dia).

import type { SupabaseClient } from "@supabase/supabase-js";
import { metaGetAll } from "@/lib/meta/client";
import { addDaysYmd } from "@/lib/meta/daily-range";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isMessagingConversationType, isNonLeadResultType, isVaga, leadResultOf } from "@/lib/meta/shared";
import { calendarSP } from "@/lib/estrategia/calc";
import { fmtCurrency } from "@/lib/format";
import { resolveClientGroup } from "@/lib/feedbacks/core";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText } from "@/lib/whatsapp/client";
import type { Acc, CheckResult } from "./auditorias/checks";

export const BOLETIM_PREF_KEY = "boletim_diario"; // por conta: true = manda o boletim
const ENVIADOS_KEY = "boletim_enviados"; // { dia: "AAAA-MM-DD", ids: [...] } — controle pra não mandar 2x

const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);
const norm = (id: string) => String(id).replace(/^act_/, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const isCampanhaClinica = (nome?: string) => !!nome && /EXAMES?|CLINICA/i.test(semAcento(nome));

type Ins = {
  campaign_name?: string;
  objective?: string;
  spend?: string;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  actions?: Array<{ action_type?: string; value?: string }>;
};
type Bloco = { spend: number; conv: number };

// Período: ontem; na segunda, sábado + domingo.
export function periodoBoletim(hoje: string): { since: string; until: string; texto: string } {
  const wd = new Date(`${hoje}T12:00:00Z`).getUTCDay(); // 0 = domingo
  const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  const ontem = addDaysYmd(hoje, -1);
  if (wd === 1) {
    const sab = addDaysYmd(hoje, -2);
    return { since: sab, until: ontem, texto: `de sábado e domingo (${sab.slice(8, 10)} e ${dm(ontem)})` };
  }
  return { since: ontem, until: ontem, texto: `de ontem (${dm(ontem)})` };
}

async function numeros(token: string, accountId: string, p: { since: string; until: string }) {
  const rows = await metaGetAll<Ins>(token, `/${act(accountId)}/insights`, {
    fields: "campaign_name,objective,spend,results,actions",
    level: "campaign",
    time_range: JSON.stringify({ since: p.since, until: p.until }),
    use_unified_attribution_setting: "true",
    limit: "500",
  }, 5);
  const ivs: Bloco = { spend: 0, conv: 0 };
  const clinica: Bloco = { spend: 0, conv: 0 };
  for (const r of rows) {
    if (isJobCampaign(r.campaign_name)) continue; // VAGA fora
    const res = leadResultOf(r.results, r.actions);
    const conversa = isMessagingConversationType(res.type);
    const geraLead = conversa || (!isVaga(r.campaign_name) && !(r.objective && EXCLUDED_OBJECTIVES.has(r.objective)) && !isNonLeadResultType(res.type));
    if (!geraLead) continue;
    const alvo = isCampanhaClinica(r.campaign_name) ? clinica : ivs;
    alvo.spend += Number(r.spend) || 0;
    alvo.conv += Math.max(0, res.value ?? 0);
  }
  return { ivs, clinica };
}

const linhas = (b: Bloco) =>
  `Conversas iniciadas: ${Math.round(b.conv)}\nCusto por conversa: ${b.conv > 0 ? fmtCurrency(b.spend / b.conv) : "—"}`;

export function textoBoletim(acc: { name: string; separar: boolean }, periodo: string, n: { ivs: Bloco; clinica: Bloco }): string {
  const topo = `Bom dia!\nSegue o boletim diário de conversas iniciadas ${periodo}.`;
  const total = { spend: n.ivs.spend + n.clinica.spend, conv: n.ivs.conv + n.clinica.conv };
  const fim = "Podem me confirmar quantas conversas iniciadas teve?"; // 18/12: pergunta no fim (pedido do Anderson)
  if (!acc.separar) return `${topo}\n\n${linhas(total)}\n\n${fim}`;
  return `${topo}\n\n*${acc.name}*\n${linhas(n.ivs)}\n\n*Clínica*\n${linhas(n.clinica)}\n\n*Total*\n${linhas(total)}\n\n${fim}`;
}

async function enviarUm(
  db: SupabaseClient,
  userId: string,
  token: string,
  creds: { api_url: string; token: string },
  a: Acc,
  periodo: { since: string; until: string; texto: string },
): Promise<string> {
  const grupo = await resolveClientGroup(db, userId, a.id);
  if (!grupo) throw new Error("sem grupo do cliente vinculado");
  const n = await numeros(token, a.id, periodo);
  await sendText(creds, grupo.id, textoBoletim({ name: a.name, separar: !!a.whatsapp2 }, periodo.texto, n));
  return grupo.name;
}

// 18/12/2026: envio MANUAL pra contas escolhidas (botão "Enviar boletim agora" da ficha). Manda mesmo com a chave
// automática desligada e mesmo que o automático já tenha ido hoje. Mesmo período e texto do automático.
export async function enviarBoletimManual(
  db: SupabaseClient,
  userId: string,
  token: string,
  contas: Acc[],
  deadline: number,
): Promise<{ enviados: Array<{ cliente: string; grupo: string }>; erros: string[] }> {
  const periodo = periodoBoletim(calendarSP().today);
  const inst = await requireWhatsappInstance(db as never, userId);
  const creds = { api_url: inst.api_url, token: inst.token };
  const enviados: Array<{ cliente: string; grupo: string }> = [];
  const erros: string[] = [];
  for (const [i, a] of contas.entries()) {
    if (Date.now() > deadline) { erros.push(`${a.name}: sem tempo — envie de novo`); continue; }
    try {
      enviados.push({ cliente: a.name, grupo: await enviarUm(db, userId, token, creds, a, periodo) });
    } catch (e) {
      erros.push(`${a.name}: ${(e as Error).message.slice(0, 150)}`);
    }
    if (i < contas.length - 1) await sleep(3000);
  }
  return { enviados, erros };
}

export async function runBoletim(db: SupabaseClient, userId: string, token: string, carteira: Acc[], deadline: number): Promise<CheckResult> {
  const errors: string[] = [];
  let calls = 0;
  let skipped = 0;
  let enviados = 0;
  const hoje = calendarSP().today;
  const periodo = periodoBoletim(hoje);

  const { data: prefs } = await db.from("user_ui_prefs").select("pref_key, pref_value").eq("user_id", userId).in("pref_key", [BOLETIM_PREF_KEY, ENVIADOS_KEY]);
  const pref = (k: string) => (prefs ?? []).find((p) => p.pref_key === k)?.pref_value as unknown;
  const ligados = (pref(BOLETIM_PREF_KEY) ?? {}) as Record<string, boolean>;
  const env = (pref(ENVIADOS_KEY) ?? {}) as { dia?: string; ids?: string[] };
  const jaFoi = new Set(env.dia === hoje ? env.ids ?? [] : []);
  const contas = carteira.filter((a) => ligados[norm(a.id)] && !jaFoi.has(norm(a.id)));
  if (!contas.length) return { findings: [], calls: 0, skipped: 0, errors: [], count: 0, checked: 0 };

  const inst = await requireWhatsappInstance(db as never, userId);
  const creds = { api_url: inst.api_url, token: inst.token };
  const salvar = () =>
    db.from("user_ui_prefs").upsert({ user_id: userId, pref_key: ENVIADOS_KEY, pref_value: { dia: hoje, ids: [...jaFoi] } }, { onConflict: "user_id,pref_key" });

  for (const a of contas) {
    if (Date.now() > deadline - 6000) { skipped++; continue; } // fica pra batida das 08h15
    try {
      await enviarUm(db, userId, token, creds, a, periodo);
      calls++;
      enviados++;
      jaFoi.add(norm(a.id));
      await salvar();
    } catch (e) {
      errors.push(`${a.name}: ${(e as Error).message.slice(0, 150)}`);
      jaFoi.add(norm(a.id)); // erro não fica tentando de novo às 08h15 (aparece no registro)
      await salvar();
    }
    await sleep(3000 + Math.floor(Math.random() * 2000)); // 3 a 5 s entre um grupo e outro
  }
  return { findings: [], calls, skipped, errors, count: enviados, checked: enviados };
}
