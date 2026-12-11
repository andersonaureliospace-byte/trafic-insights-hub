"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/estrategia/shell";
import { Btn, Card, fmtBRL, fmtInt } from "@/components/estrategia/ui";

type OfferKind = "geral" | "promo" | "exame";
type PendingAdset = { id: string; name: string; campaignName: string | null; managerUrl: string };
type OfferMetric = { spend: number; conversations: number; cpa: number | null; percentage: number | null };
type OfferAccount = {
  id: string;
  name: string;
  spend: number | null;
  conversations: number | null;
  cpa: number | null;
  offers: Record<OfferKind, OfferMetric> | null;
  pending: PendingAdset[];
  metricsError: string | null;
};
type ScanResult = {
  range: { since: string; until: string };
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

function percent(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(value);
}

function accountCpa(account: OfferAccount) {
  return account.cpa == null ? "—" : fmtBRL(account.cpa);
}

export function OfertasPage() {
  const [data, setData] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/estrategia/ofertas", { method: "POST", cache: "no-store" });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "Não foi possível ler as ofertas.");
      setData(result as ScanResult);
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

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Ofertas ativas"
        sub={data ? `Leitura ao vivo da Meta · ${dateLabel(data.range.since)} a ${dateLabel(data.range.until)} (últimos 7 dias + hoje)${lastRead ? ` · lido às ${lastRead}` : ""}` : "Leitura dos conjuntos ativos e resultados por tipo de oferta"}
      >
        <Btn primary onClick={() => void scan()} disabled={loading}>
          {loading ? "Lendo contas…" : "Atualizar leitura"}
        </Btn>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        <p className="text-xs text-zinc-500">A leitura identifica Geral, Promo e Exame pelo nome do conjunto. A porcentagem mostra a participação nas conversas da conta; o CPA segue a regra do painel. Conjuntos sem tipo aparecem para você corrigir no Gerenciador.</p>
        {error ? <Card className="p-4 text-sm text-red-700 dark:text-red-300">Não foi possível concluir a leitura: {error}</Card> : null}
        {!data && loading ? <Card className="p-8 text-center text-sm text-zinc-500">Lendo conjuntos ativos e métricas na Meta…</Card> : null}
        {data ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-500">
              <span>{data.accounts.length} contas lidas · {pendingCount} conjuntos precisam de oferta</span>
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
                    <p className="mt-0.5 text-xs text-zinc-500">{account.conversations == null ? "Métricas indisponíveis" : `${fmtInt(account.conversations)} conversas · ${fmtBRL(account.spend ?? 0)} investidos`}</p>
                  </div>
                  <div className="rounded-lg bg-zinc-100 px-3 py-2 text-right dark:bg-white/5">
                    <div className="text-[11px] text-zinc-500">CPA da conta</div>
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
                          <span className="text-xs text-zinc-500">{percent(metric?.percentage ?? null)} das conversas</span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                          <div><div className="text-xs text-zinc-500">Conversas</div><div className="font-semibold tabular-nums">{metric ? fmtInt(metric.conversations) : "—"}</div></div>
                          <div><div className="text-xs text-zinc-500">CPA da oferta</div><div className="font-semibold tabular-nums">{metric?.cpa == null ? "—" : fmtBRL(metric.cpa)}</div></div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {account.metricsError ? <div className="px-4 pb-3 text-xs text-amber-700 dark:text-amber-300">Métricas indisponíveis: {account.metricsError}</div> : null}
                {account.pending.length ? (
                  <div className="border-t border-amber-500/25 bg-amber-500/5 px-4 py-3">
                    <div className="mb-2 text-sm font-semibold text-amber-800 dark:text-amber-200">Oferta não identificada · {account.pending.length}</div>
                    <ul className="space-y-2">
                      {account.pending.map((adset) => (
                        <li key={adset.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-white/50 px-3 py-2 dark:bg-[#0D1830]/70">
                          <div className="min-w-0">
                            <div className="break-words text-sm font-medium">{adset.name}</div>
                            {adset.campaignName ? <div className="mt-0.5 break-words text-xs text-zinc-500">{adset.campaignName}</div> : null}
                          </div>
                          <a href={adset.managerUrl} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300">Abrir conjunto no Gerenciador ↗</a>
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
