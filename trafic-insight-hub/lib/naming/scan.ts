// Padrão de nomes (Etapa 140) — varredura na Meta + ajuste automático de idade/data.
// Escopo: contas exibidas, ativas e "IVS" (o padrão de nomes é das unidades IVS). Só olha o que está LIGADO
// (ativo ou programado/em análise; campanhas, conjuntos e anúncios), e ignora campanhas [VAGA] (têm padrão próprio).

import type { createClient } from "@/lib/supabase/server";
import { metaGet, metaGetAll, metaPost } from "@/lib/meta/client";
import { ACTIVE_ISH_STATUSES } from "@/lib/meta/insights";
import { inactiveAccountIds } from "@/lib/accounts/inactive";
import { publishAlert } from "@/lib/alerts/notifications";
import { checkAdName, checkAdsetName, checkCampaignName, type TargetingLike } from "@/lib/naming/rules";
import { getAdFileNames } from "@/lib/meta/ad-file-names";
import { getAuditSince, syncNamingPending } from "@/lib/naming/pending";

type Db = Awaited<ReturnType<typeof createClient>>;

export type NamingEntity = "campaign" | "adset" | "ad";

export interface NamingItem {
  entity: NamingEntity;
  id: string;
  ad_account_id: string;
  client_name: string;
  current_name: string;
  suggestion: string | null;
  problems: string[];
  needsInput: boolean;
  autoFix: boolean;
  autoName: string | null; // Etapa 192: o nome que o ajuste automático aplica
  created_time?: string | null; // Etapa 353: quando foi criado na Meta (a auditoria dos novos usa)
}

export interface NamingAccount {
  ad_account_id: string;
  client_name: string;
  // Etapa 241: identificação do responsável da conta na nomenclatura (cadastro de Gestores). null = não cadastrada.
  manager?: string | null;
}

// Etapa 241: gestores do Hub estratégico (user_ui_prefs "gestores") → nome → identificação na nomenclatura.
async function managerTags(db: Db, userId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const { data } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", "gestores").maybeSingle();
    for (const g of Array.isArray(data?.pref_value) ? (data.pref_value as unknown[]) : []) {
      if (g && typeof g === "object") {
        const name = String((g as { name?: unknown }).name ?? "").trim();
        const tag = String((g as { tag?: unknown }).tag ?? "").trim();
        if (name && tag) out.set(name, tag.toUpperCase());
      }
    }
  } catch {
    /* sem cadastro: aceita a identificação que estiver no nome */
  }
  return out;
}

const VAGA_RE = /\bvaga\b/i;
const CONCURRENCY = 3;
const RENAME_DELAY_MS = 2000;

export async function namingAccounts(db: Db, userId: string): Promise<NamingAccount[]> {
  const { data: selected, error } = await db.from("user_selected_accounts").select("ad_account_id").eq("user_id", userId);
  if (error) throw error;
  const off = await inactiveAccountIds(db, userId);
  const ids = (selected ?? []).map((s) => s.ad_account_id as string).filter((id) => !off.has(id));
  if (ids.length === 0) return [];
  type Row = { ad_account_id: string; client_name: string | null; responsible?: string | null };
  const first = await db.from("account_bindings").select("ad_account_id, client_name, responsible").eq("user_id", userId).in("ad_account_id", ids);
  let bindings = first.data as Row[] | null;
  let bErr = first.error;
  if (bErr && /responsible/.test(bErr.message)) {
    // SQL 0041 ainda não rodado: segue sem responsável
    const second = await db.from("account_bindings").select("ad_account_id, client_name").eq("user_id", userId).in("ad_account_id", ids);
    bindings = second.data as Row[] | null;
    bErr = second.error;
  }
  if (bErr) throw bErr;
  const tags = await managerTags(db, userId);
  return (bindings ?? [])
    .map((b) => ({
      ad_account_id: b.ad_account_id,
      client_name: (b.client_name ?? "").trim(),
      manager: b.responsible ? (tags.get(b.responsible.trim()) ?? null) : null,
    }))
    .filter((b) => b.client_name && /\bIVS\b/i.test(b.client_name));
}

interface CampaignRow {
  id: string;
  name?: string;
  objective?: string;
  created_time?: string;
}
interface AdsetRow {
  id: string;
  name?: string;
  created_time?: string;
  start_time?: string; // Etapa 353: a DATA do nome é o início da veiculação (o conjunto pode ser criado hoje pra rodar dia 01)
  targeting?: TargetingLike;
  campaign_id?: string;
  campaign?: { name?: string };
}
interface AdRow {
  id: string;
  name?: string;
  created_time?: string;
  campaign?: { name?: string };
  adset?: { name?: string };
}

// "Ativo" aqui = ligado: ativo + programado/em análise/processando (mesma lista que o Invest. diário usa). Pausado, arquivado e reprovado ficam de fora.
const ACTIVE_FILTER = (field: string) => JSON.stringify([{ field, operator: "IN", value: ACTIVE_ISH_STATUSES }]);

// Etapa 353: com `since`, os anúncios criados depois dessa data são conferidos também contra o nome do arquivo da mídia.
export async function scanAccountNames(token: string, acc: NamingAccount, opts: { since?: string | null } = {}): Promise<NamingItem[]> {
  const act = acc.ad_account_id.startsWith("act_") ? acc.ad_account_id : `act_${acc.ad_account_id}`;
  const [campaigns, adsets, ads] = await Promise.all([
    metaGetAll<CampaignRow>(token, `/${act}/campaigns`, { fields: "id,name,objective,created_time", limit: "500", filtering: ACTIVE_FILTER("campaign.effective_status") }),
    metaGetAll<AdsetRow>(token, `/${act}/adsets`, {
      fields: "id,name,created_time,start_time,targeting,campaign_id,campaign{name}",
      limit: "200",
      filtering: ACTIVE_FILTER("adset.effective_status"),
    }),
    metaGetAll<AdRow>(token, `/${act}/ads`, { fields: "id,name,created_time,campaign{name},adset{name}", limit: "500", filtering: ACTIVE_FILTER("ad.effective_status") }),
  ]);

  const sinceMs = opts.since ? Date.parse(opts.since) : NaN;
  const isNew = (t?: string) => !Number.isNaN(sinceMs) && !!t && Date.parse(t) >= sinceMs;
  const newAdIds = ads.filter((a) => isNew(a.created_time) && !VAGA_RE.test(a.campaign?.name ?? "")).map((a) => a.id);
  const fileNames = newAdIds.length > 0 ? await getAdFileNames(token, act, newAdIds) : new Map<string, string>();

  const items: NamingItem[] = [];
  const push = (entity: NamingEntity, id: string, name: string, c: ReturnType<typeof checkAdName>, created?: string) => {
    if (c.ok) return;
    items.push({
      entity,
      id,
      ad_account_id: acc.ad_account_id,
      client_name: acc.client_name,
      current_name: name,
      suggestion: c.suggestion,
      problems: c.problems,
      needsInput: c.needsInput,
      autoFix: c.autoFix,
      autoName: c.autoName ?? null,
      created_time: created ?? null,
    });
  };

  // Etapa 241: campanha de vaga entra na conferência (precisa começar com [VAGA]); conjuntos e criativos dela não.
  for (const c of campaigns) {
    const name = c.name ?? "";
    push("campaign", c.id, name, checkCampaignName(name, acc.client_name, c.objective ?? null), c.created_time);
  }
  for (const a of adsets) {
    const name = a.name ?? "";
    if (VAGA_RE.test(a.campaign?.name ?? "")) continue;
    push("adset", a.id, name, checkAdsetName({ name, createdTime: a.start_time ?? a.created_time ?? null, targeting: a.targeting, manager: acc.manager ?? null }), a.created_time);
  }
  for (const ad of ads) {
    const name = ad.name ?? "";
    if (VAGA_RE.test(ad.campaign?.name ?? "")) continue;
    push(
      "ad",
      ad.id,
      name,
      checkAdName(name, { adsetName: ad.adset?.name ?? null, createdTime: ad.created_time ?? null, fileName: fileNames.get(ad.id) ?? null }),
      ad.created_time,
    );
  }
  return items;
}

export interface KeptItem {
  entity_id: string;
  entity: NamingEntity;
  ad_account_id: string | null;
  client_name: string | null;
  name: string | null;
}

// Itens marcados como "personalizados": a aba e o ajuste automático não mexem neles (supabase/migrations/0033).
export async function loadKept(db: Db, userId: string): Promise<KeptItem[]> {
  const { data, error } = await db
    .from("naming_exceptions")
    .select("entity_id, entity, ad_account_id, client_name, name")
    .eq("user_id", userId)
    .order("client_name");
  if (error) {
    console.error("naming_exceptions indisponível (rode a migration 0033) — segue sem exceções:", error.message);
    return [];
  }
  return (data ?? []) as KeptItem[];
}

export async function keepNaming(
  db: Db,
  userId: string,
  it: { id: string; entity: NamingEntity; ad_account_id: string | null; client_name: string | null; name: string | null },
): Promise<void> {
  const { error } = await db.from("naming_exceptions").upsert(
    { user_id: userId, entity_id: it.id, entity: it.entity, ad_account_id: it.ad_account_id, client_name: it.client_name, name: it.name },
    { onConflict: "user_id,entity_id" },
  );
  if (error) throw new Error(`Não consegui guardar como personalizado (${error.message}). Rode a migration 0033_naming_exceptions.sql no Supabase.`);
}

export async function releaseNaming(db: Db, userId: string, id: string): Promise<void> {
  const { error } = await db.from("naming_exceptions").delete().eq("user_id", userId).eq("entity_id", id);
  if (error) throw new Error(error.message);
}

// Depois de aceitar um nome EDITADO por você: se ele continua fora da regra, é personalização de propósito → guarda como personalizado.
export async function stillDivergent(token: string, entity: NamingEntity, id: string, name: string, clientName: string | null): Promise<boolean> {
  if (entity === "campaign") {
    const c = await metaGet<{ objective?: string }>(token, `/${id}`, { fields: "objective" }).catch(() => ({ objective: undefined }));
    return !checkCampaignName(name, clientName, c.objective ?? null).ok;
  }
  if (entity === "ad") {
    const a = await metaGet<{ created_time?: string; adset?: { name?: string } }>(token, `/${id}`, { fields: "created_time,adset{name}" }).catch(
      () => ({}) as { created_time?: string; adset?: { name?: string } },
    );
    return !checkAdName(name, { adsetName: a.adset?.name ?? null, createdTime: a.created_time ?? null }).ok;
  }
  const r = await metaGet<{ created_time?: string; start_time?: string; targeting?: TargetingLike }>(token, `/${id}`, { fields: "created_time,start_time,targeting" });
  return !checkAdsetName({ name, createdTime: r.start_time ?? r.created_time ?? null, targeting: r.targeting }).ok;
}

export async function scanAllNames(
  db: Db,
  userId: string,
  token: string,
  onlyAccountId?: string,
  opts: { since?: string | null } = {},
): Promise<{ items: NamingItem[]; failedAccounts: string[]; accounts: NamingAccount[]; kept: KeptItem[]; scannedIds: string[] }> {
  let accounts = await namingAccounts(db, userId);
  if (onlyAccountId) accounts = accounts.filter((a) => a.ad_account_id === onlyAccountId);
  const items: NamingItem[] = [];
  const failedAccounts: string[] = [];
  const scannedIds: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < accounts.length) {
      const acc = accounts[next++];
      try {
        items.push(...(await scanAccountNames(token, acc, opts)));
        scannedIds.push(acc.ad_account_id);
      } catch (e) {
        console.error("naming scan err (non-fatal)", acc.ad_account_id, e);
        failedAccounts.push(acc.client_name);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, accounts.length) }, worker));
  const kept = await loadKept(db, userId);
  const keptIds = new Set(kept.map((k) => k.entity_id));
  return {
    items: items.filter((i) => !keptIds.has(i.id)),
    failedAccounts,
    accounts,
    kept: onlyAccountId ? kept.filter((k) => k.ad_account_id === onlyAccountId) : kept,
    scannedIds,
  };
}

export async function renameEntity(token: string, id: string, name: string): Promise<void> {
  await metaPost(token, `/${id}`, { name });
}

export interface AutoFixResult {
  fixed: Array<{ id: string; from: string; to: string; client_name: string }>;
  failed: Array<{ id: string; error: string }>;
  failedAccounts: string[];
  sendError: string | null;
}

// Ajusta sozinho (sem aprovação) os conjuntos em que SÓ a idade e/ou a data divergem — os dois dados vêm direto da Meta.
// Etapa 192: e tira o "Cópia" de campanhas, conjuntos e anúncios (o resto do nome, se precisar, fica pra aprovação).
export async function runNamingAutoFix(
  db: Db,
  userId: string,
  token: string,
  opts: { send: boolean; deadlineMs?: number } = { send: false },
): Promise<AutoFixResult> {
  const deadline = opts.deadlineMs ?? Date.now() + 50_000;
  const { items, failedAccounts } = await scanAllNames(db, userId, token);
  const todo = items.filter((i) => i.autoFix && i.autoName && i.autoName !== i.current_name);
  const fixed: AutoFixResult["fixed"] = [];
  const failed: AutoFixResult["failed"] = [];
  for (const it of todo) {
    if (Date.now() + RENAME_DELAY_MS + 2000 > deadline) break;
    try {
      await renameEntity(token, it.id, it.autoName!);
      fixed.push({ id: it.id, from: it.current_name, to: it.autoName!, client_name: it.client_name });
    } catch (e) {
      failed.push({ id: it.id, error: (e as Error).message.slice(0, 200) });
    }
    await new Promise((r) => setTimeout(r, RENAME_DELAY_MS));
  }
  let sendError: string | null = null;
  if (opts.send && fixed.length > 0) {
    try {
      await publishAlert(db, userId, {
        kind: "naming-fix",
        title: `✏️ Nomes ajustados automaticamente (idade/data/"Cópia") — ${fixed.length} ${fixed.length > 1 ? "itens" : "item"}`,
        body: fixed.map((f) => `• ${f.client_name}: ${f.from} → ${f.to}`).join("\n"),
        count: fixed.length,
      });
    } catch (e) {
      sendError = (e as Error).message;
    }
  }
  return { fixed, failed, failedAccounts, sendError };
}

// Etapa 353: auditoria de nomenclatura dos NOVOS — só LÊ e grava as pendências pro popup do gestor (não renomeia nada sozinha).
// Automação própria ("naming-audit"), separada do ajuste automático ("naming-fix", que fica pausado no standby do operacional).
export async function runNamingAudit(
  db: Db,
  userId: string,
  token: string,
): Promise<{ opened: number; resolved: number; failedAccounts: string[] }> {
  const since = await getAuditSince(db, userId);
  const { items, failedAccounts, scannedIds } = await scanAllNames(db, userId, token, undefined, { since });
  const r = await syncNamingPending(db, userId, { since, items, fixed: [], scannedIds });
  return { ...r, failedAccounts };
}
