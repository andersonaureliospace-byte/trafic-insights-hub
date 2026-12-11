"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/estrategia/shell";
import { Btn, Card, fmtBRL, fmtInt } from "@/components/estrategia/ui";
import { loadOfferFlags, saveOfferFlags, type OfferFlags } from "@/components/estrategia/use-carteira";

type OfferKind = "geral" | "promo" | "exame";
type PendingAdset = { id: string; name: string; campaignName: string | null; managerUrl: string; suggestedKind: OfferKind; suggestedName: string };
type OfferMetric = { spend: number; conversations: number; cpa: number | null; todaySpend: number; investmentPercentage: number | null };
type OfferAccount = {
  id: string;
  name: string;
  spend: number | null;
  conversations: number | null;
  cpa: number | null;
  todaySpend: number | null;
  offers: Record<OfferKind, OfferMetric> | null;
  pending: PendingAdset[];
  metricsError: string | null;
  hasActiveExam: boolean;
  examExpected: boolean;
};
type ScanResult = {
  range: { cpa: { since: string; until: string }; investment: { since: string; until: string } };
  scannedAt: string;
  accounts: OfferAccount[];
  failed: Array<{ id: string; name: string; error: string }>;
};

const OFFER_LABELS: Array<{ id: OfferKind; label: string }> = [
  { id: "geral", label: "Geral" },
  { id: "promo", label: "Promo" },
  { id: "exame", label: "Exame" },
];

function dateLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function investmentPercent(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(value);
}

function accountCpa(account: OfferAccount) {
  return account.cpa == null ? "—" : fmtBRL(account.cpa);
}

export function OfertasPage() {
  const [data, setData] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(0);
  const [bulkFailures, setBulkFailures] = useState<Array<{ accountName: string; adsetName: string; error: string }>>([]);
  const [savingExamId, setSavingExamId] = useState<string | null>(null);

  const scan = useCallback(async (accountId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/estrategia/ofertas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountId ? { accountId } : {}),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "Não foi possível ler as ofertas.");
      if (!accountId) {
        setData(result as ScanResult);
      } else {
        setData((current) => {
          if (!current) return result as ScanResult;
          const changedIds = new Set<string>([
            ...(result.accounts as OfferAccount[]).map((item) => item.id),
            ...(result.failed as Array<{ id: string }>).map((item) => item.id),
          ]);
          return {
            ...(result as ScanResult),
            accounts: [...current.accounts.filter((item) => !changedIds.has(item.id)), ...(result.accounts as OfferAccount[])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
            failed: [...current.failed.filter((item) => !changedIds.has(item.id)), ...(result.failed as ScanResult["failed"])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
          };
        });
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- inicia a leitura quando a tela abre
    void scan();
  }, [scan]);

  const pendingCount = useMemo(() => (data?.accounts ?? []).reduce((sum, account) => sum + account.pending.length, 0), [data]);
  const lastRead = useMemo(() => data?.scannedAt ? new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(data.scannedAt)) : null, [data]);

  async function renameAdset(accountId: string, adset: PendingAdset, name: string) {
    const key = `${accountId}:${adset.id}`;
    setSavingId(key);
    setError(null);
    setBulkFailures([]);
    try {
      const response = await fetch("/api/estrategia/ofertas/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId, adsetId: adset.id, name }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "Não foi possível alterar o conjunto.");
      setEditingId(null);
      setNotice(`Conjunto atualizado no Gerenciador: ${result.name}`);
      await scan(accountId);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingId(null);
    }
  }

  async function applyAllSuggestions() {
    if (!data || pendingCount === 0) return;
    const items = data.accounts.flatMap((account) => account.pending.map((adset) => ({
      accountId: account.id,
      adsetId: adset.id,
      expectedName: adset.name,
      name: adset.suggestedName,
      accountName: account.name,
      adsetName: adset.name,
    })));
    const confirmed = window.confirm(
      `Aplicar as sugestões para ${items.length} conjuntos ativos? Os nomes serão alterados diretamente no Gerenciador de Anúncios.`,
    );
    if (!confirmed) return;

    setSavingAll(true);
    setBulkProgress(0);
    setError(null);
    setNotice(null);
    setBulkFailures([]);
    try {
      const outcomes: Array<{ accountId: string; adsetId: string; expectedName: string; ok: boolean; error?: string }> = [];
      for (let start = 0; start < items.length; start += 50) {
        const batch = items.slice(start, start + 50);
        try {
          const response = await fetch("/api/estrategia/ofertas/rename/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: batch }),
          });
          const result = await response.json();
          if (!response.ok || result.error) throw new Error(result.error || "Não foi possível aplicar este lote.");
          outcomes.push(...(result.results as typeof outcomes));
          setBulkProgress(Math.min(start + batch.length, items.length));
        } catch (cause) {
          outcomes.push(...batch.map((item) => ({
            accountId: item.accountId,
            adsetId: item.adsetId,
            expectedName: item.expectedName,
            ok: false,
            error: `Este lote não foi concluído: ${(cause as Error).message}`,
          })));
          break;
        }
      }
      const applied = outcomes.filter((item) => item.ok);
      const failed = outcomes.filter((item) => !item.ok);
      const appliedKeys = new Set(applied.map((item) => `${item.accountId}:${item.adsetId}`));
      const labels = new Map(items.map((item) => [`${item.accountId}:${item.adsetId}`, item] as const));

      setData((current) => current ? {
        ...current,
        accounts: current.accounts.map((account) => ({
          ...account,
          pending: account.pending.filter((adset) => !appliedKeys.has(`${account.id}:${adset.id}`)),
        })),
      } : current);
      setNotice(
        applied.length
          ? `${applied.length} sugestão(ões) aplicada(s) no Gerenciador. Atualize a leitura para recalcular as métricas por oferta.${failed.length ? ` ${failed.length} falharam; veja os detalhes abaixo.` : ""}`
          : "Nenhuma sugestão foi aplicada. Veja os motivos abaixo.",
      );
      setBulkFailures(failed.map((item) => {
        const label = labels.get(`${item.accountId}:${item.adsetId}`);
        return { accountName: label?.accountName ?? item.accountId, adsetName: label?.adsetName ?? item.adsetId, error: item.error ?? "Não foi possível renomear o conjunto." };
      }));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingAll(false);
    }
  }

  async function setExamExpected(account: OfferAccount, expected: boolean) {
    setSavingExamId(account.id);
    setError(null);
    try {
      const all = await loadOfferFlags();
      const current: OfferFlags = all[account.id] ?? { exame: true };
      await saveOfferFlags({ ...all, [account.id]: { ...current, exame: expected } });
      setData((currentData) => currentData ? {
        ...currentData,
        accounts: currentData.accounts.map((item) => item.id === account.id ? { ...item, examExpected: expected } : item),
      } : currentData);
      setNotice(expected ? `A conta ${account.name} voltou a monitorar Exame.` : `A conta ${account.name} foi marcada como sem Exame.`);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingExamId(null);
    }
  }

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Ofertas ativas"
        sub={data ? `Leitura ao vivo da Meta · CPA e conversas de ${dateLabel(data.range.cpa.since)} a ${dateLabel(data.range.cpa.until)} (últimos 2 dias + hoje) · investimento de hoje${lastRead ? ` · lido às ${lastRead}` : ""}` : "Leitura dos conjuntos ativos e resultados por tipo de oferta"}
      >
        {pendingCount > 0 ? (
          <Btn onClick={() => void applyAllSuggestions()} disabled={loading || savingAll || !!savingId} title="Aplica no Gerenciador todas as sugestões encontradas nesta leitura.">
            {savingAll ? `Aplicando ${bulkProgress}/${pendingCount}…` : `Aplicar sugestões (${pendingCount})`}
          </Btn>
        ) : null}
        <Btn primary onClick={() => void scan()} disabled={loading || savingAll || !!savingId}>
          {loading ? "Lendo contas…" : "Atualizar leitura"}
        </Btn>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        <p className="text-xs text-zinc-500">O CPA usa os últimos 2 dias + hoje. A porcentagem de cada oferta é a parte do investimento total da conta gasta hoje. Sugestão: Exame aparece em qualquer parte do nome; multifocal, armação, boleto, crediário e qualidade são Geral; os demais são Promo. Aplicar sugestão altera o nome na Meta; editar permite revisar antes.</p>
        {error ? <Card className="p-4 text-sm text-red-700 dark:text-red-300">Não foi possível concluir: {error}</Card> : null}
        {notice ? <Card className="p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</Card> : null}
        {bulkFailures.length ? (
          <Card className="max-h-60 divide-y divide-amber-500/20 overflow-y-auto border-amber-500/30 p-3 text-sm">
            <div className="pb-2 font-semibold text-amber-800 dark:text-amber-200">Conjuntos que não foram atualizados · {bulkFailures.length}</div>
            {bulkFailures.map((item, index) => (
              <div key={`${item.accountName}:${item.adsetName}:${index}`} className="py-2">
                <div className="font-medium">{item.accountName} · {item.adsetName}</div>
                <div className="text-xs text-amber-700 dark:text-amber-300">{item.error}</div>
              </div>
            ))}
          </Card>
        ) : null}
        {!data && loading ? <Card className="p-8 text-center text-sm text-zinc-500">Lendo conjuntos ativos e métricas na Meta…</Card> : null}
        {data ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-500">
              <span>{data.accounts.length} contas lidas · {pendingCount} conjuntos com sugestão de nome</span>
              {data.failed.length ? <span className="text-amber-700 dark:text-amber-300">{data.failed.length} contas com falha na leitura</span> : <span>Leitura concluída</span>}
            </div>
            {data.failed.length ? (
              <Card className="divide-y divide-zinc-200 dark:divide-white/10">
                {data.failed.map((item) => (
                  <div key={item.id} className="p-3 text-sm">
                    <div className="font-semibold">{item.name}</div>
                    <div className="mt-1 text-amber-700 dark:text-amber-300">Não foi possível ler os conjuntos: {item.error}</div>
                  </div>
                ))}
              </Card>
            ) : null}
            {!data.accounts.length && !data.failed.length ? <Card className="p-8 text-center text-sm text-zinc-500">Nenhuma conta ativa da carteira para ler.</Card> : null}
            {data.accounts.map((account) => (
              <Card key={account.id} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
                  <div>
                    <h2 className="font-display font-bold">{account.name}</h2>
                    <p className="mt-0.5 text-xs text-zinc-500">{account.conversations == null ? "Métricas indisponíveis" : `${fmtInt(account.conversations)} conversas · ${fmtBRL(account.spend ?? 0)} investidos no período · ${fmtBRL(account.todaySpend ?? 0)} hoje`}</p>
                  </div>
                  <div className="rounded-lg bg-zinc-100 px-3 py-2 text-right dark:bg-white/5">
                    <div className="text-[11px] text-zinc-500">CPA da conta · 3 dias</div>
                    <div className="font-display font-bold tabular-nums">{accountCpa(account)}</div>
                  </div>
                </div>

                <div className="grid gap-2 p-3 sm:grid-cols-3">
                  {OFFER_LABELS.map(({ id, label }) => {
                    const metric = account.offers?.[id];
                    return (
                      <div key={id} className="rounded-lg border border-zinc-200 p-3 dark:border-white/10">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="font-semibold">{label}</h3>
                          <span className="text-xs text-zinc-500">{investmentPercent(metric?.investmentPercentage ?? null)} do investimento hoje</span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                          <div><div className="text-xs text-zinc-500">Investido hoje</div><div className="font-semibold tabular-nums">{metric ? fmtBRL(metric.todaySpend) : "—"}</div></div>
                          <div><div className="text-xs text-zinc-500">CPA · 3 dias</div><div className="font-semibold tabular-nums">{metric?.cpa == null ? "—" : fmtBRL(metric.cpa)}</div></div>
                          <div className="col-span-2"><div className="text-xs text-zinc-500">Conversas · 3 dias</div><div className="font-semibold tabular-nums">{metric ? fmtInt(metric.conversations) : "—"}</div></div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {account.metricsError ? <div className="px-4 pb-3 text-xs text-amber-700 dark:text-amber-300">Métricas indisponíveis: {account.metricsError}</div> : null}
                {!account.hasActiveExam ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-4 py-3 text-sm dark:border-white/10">
                    <div className={account.examExpected ? "text-amber-700 dark:text-amber-300" : "text-zinc-500"}>
                      {account.examExpected ? "Nenhum conjunto de Exame identificado nesta conta." : "Conta marcada como sem Exame."}
                    </div>
                    <Btn small onClick={() => void setExamExpected(account, !account.examExpected)} disabled={savingExamId === account.id}>
                      {savingExamId === account.id ? "Salvando…" : account.examExpected ? "Esta conta não anuncia Exame" : "Voltar a monitorar Exame"}
                    </Btn>
                  </div>
                ) : null}
                {account.pending.length ? (
                  <div className="border-t border-amber-500/25 bg-amber-500/5 px-4 py-3">
                    <div className="mb-2 text-sm font-semibold text-amber-800 dark:text-amber-200">Sugestões para conjuntos · {account.pending.length}</div>
                    <ul className="space-y-2">
                      {account.pending.map((adset) => (
                        <li key={adset.id} className="rounded-lg border border-amber-500/20 bg-white/50 px-3 py-2 dark:bg-[#0D1830]/70">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="break-words text-sm font-medium">{adset.name}</div>
                              {adset.campaignName ? <div className="mt-0.5 break-words text-xs text-zinc-500">{adset.campaignName}</div> : null}
                              <div className="mt-1 text-xs font-semibold text-blue-700 dark:text-blue-300">Sugestão: {adset.suggestedKind.toUpperCase()}</div>
                            </div>
                            <a href={adset.managerUrl} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300">Abrir no Gerenciador ↗</a>
                          </div>
                          {editingId === `${account.id}:${adset.id}` ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <input value={editName} onChange={(event) => setEditName(event.target.value)} aria-label={`Novo nome para ${adset.name}`} className="h-9 min-w-[220px] flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]" />
                              <Btn primary small onClick={() => void renameAdset(account.id, adset, editName)} disabled={savingId === `${account.id}:${adset.id}` || savingAll}>{savingId === `${account.id}:${adset.id}` ? "Salvando…" : "Salvar no Gerenciador"}</Btn>
                              <Btn small onClick={() => setEditingId(null)} disabled={savingId === `${account.id}:${adset.id}` || savingAll}>Cancelar</Btn>
                            </div>
                          ) : (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Btn primary small onClick={() => void renameAdset(account.id, adset, adset.suggestedName)} disabled={!!savingId || savingAll}>{savingId === `${account.id}:${adset.id}` ? "Aplicando…" : `Aplicar sugestão ${adset.suggestedKind.toUpperCase()}`}</Btn>
                              <Btn small onClick={() => { setEditingId(`${account.id}:${adset.id}`); setEditName(adset.suggestedName); }} disabled={!!savingId || savingAll}>Editar nome</Btn>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </Card>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
