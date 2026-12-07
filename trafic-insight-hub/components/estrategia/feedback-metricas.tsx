"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { DailyCpaPoint } from "@/lib/meta/daily-cpa";

const L = 66;
const R = 614;
const T = 42;
const B = 247;
const H = 300;

function niceStep(max: number) {
  const raw = Math.max(max, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
}

function dateLabel(date: string) {
  const [, month, day] = date.split("-");
  return `${day}/${month}`;
}

function fullDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

function money(value: number, decimals = 2) {
  return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function pathFor(points: Array<{ x: number; y: number }>) {
  if (points.length < 2) return points.length ? `M${points[0].x} ${points[0].y}` : "";
  let path = `M${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    path += ` C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)} ${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)} ${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x} ${p2.y}`;
  }
  return path;
}

function Quadro({ titulo, children, label, id }: { titulo: string; children: ReactNode; label: string; id: string }) {
  return (
    <section className="min-w-0 rounded-xl border border-[#dce3ec] bg-white px-4 pt-4 pb-2 shadow-[0_3px_7px_rgba(15,23,42,0.12)]">
      <h3 className="text-[15px] font-semibold text-[#1c3458]">{titulo}</h3>
      <svg viewBox={`0 0 640 ${H}`} role="img" aria-labelledby={id} className="mt-1 block h-auto w-full">
        <title id={id}>{label}</title>
        {children}
      </svg>
    </section>
  );
}

function ResultadoPorDia({ dias, nome }: { dias: DailyCpaPoint[]; nome: string }) {
  const gradientId = `fb-area-${nome.replace(/[^a-z0-9]/gi, "")}`;
  const step = Math.max(1, Math.ceil(Math.max(1, ...dias.map((d) => d.results)) / 4));
  const max = step * 4;
  const stepX = dias.length > 1 ? (R - L) / (dias.length - 1) : 0;
  const points = dias.map((d, i) => ({ x: dias.length > 1 ? L + stepX * i : (L + R) / 2, y: B - (d.results / max) * (B - T) }));
  const line = pathFor(points);
  const area = points.length > 1 ? `${line} L${points[points.length - 1].x} ${B} L${points[0].x} ${B} Z` : "";

  return (
    <Quadro titulo="Resultado por dia" label={`Resultado por dia de ${nome}`} id="fb-resultados-title">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7775f4" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#7775f4" stopOpacity="0.08" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((tick) => {
        const y = B - (tick / 4) * (B - T);
        return (
          <g key={tick}>
            <text x={L - 11} y={y + 4} textAnchor="end" fontSize="12" fill="#9aa5b7">{Math.round((max * tick) / 4)}</text>
            {tick === 0 ? <line x1={L} x2={R} y1={B} y2={B} stroke="#aab3c1" strokeWidth="1.2" /> : null}
          </g>
        );
      })}
      <line x1={L} x2={L} y1={T} y2={B} stroke="#aab3c1" strokeWidth="1.2" />
      {area ? <path d={area} fill={`url(#${gradientId})`} /> : null}
      {points.length > 1 ? <path d={line} fill="none" stroke="#7775f4" strokeWidth="2.5" /> : null}
      {dias.map((d, i) => {
        const p = points[i];
        return (
          <g key={d.date}>
            <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="12" fontWeight="700" fill="#19365b">{d.results}</text>
            <circle cx={p.x} cy={p.y} r="11" fill="transparent">
              <title>{`${fullDate(d.date)} · Resultados: ${d.results}`}</title>
            </circle>
            <text x={p.x} y="280" textAnchor="middle" fontSize="12" fill="#9aa5b7">{dateLabel(d.date)}</text>
          </g>
        );
      })}
    </Quadro>
  );
}

function CustoPorResultado({ dias, nome }: { dias: DailyCpaPoint[]; nome: string }) {
  const dailyCosts = dias.map((d) => (d.results > 0 ? d.spend / d.results : null));
  const results = dias.reduce((total, d) => total + d.results, 0);
  const spend = dias.reduce((total, d) => total + d.spend, 0);
  const average = results > 0 ? spend / results : null;
  const step = niceStep(Math.max(1, ...dailyCosts.map((v) => v ?? 0), average ?? 0));
  const max = step * 4;
  const yFor = (value: number) => B - (value / max) * (B - T);
  const slot = (R - L) / Math.max(dias.length, 1);
  const barWidth = Math.min(40, slot * 0.56);

  return (
    <Quadro titulo="Custo por resultado agrupado por dia" label={`Custo por resultado agrupado por dia de ${nome}`} id="fb-custo-title">
      {[0, 1, 2, 3, 4].map((tick) => {
        const y = B - (tick / 4) * (B - T);
        return (
          <g key={tick}>
            <text x={L - 11} y={y + 4} textAnchor="end" fontSize="12" fill="#9aa5b7">{money((max * tick) / 4)}</text>
            {tick === 0 ? <line x1={L} x2={R} y1={B} y2={B} stroke="#aab3c1" strokeWidth="1.2" /> : null}
          </g>
        );
      })}
      <line x1={L} x2={L} y1={T} y2={B} stroke="#aab3c1" strokeWidth="1.2" />
      {dias.map((d, i) => {
        const cost = dailyCosts[i];
        const x = L + slot * (i + 0.5);
        const y = cost == null ? B : yFor(cost);
        return (
          <g key={d.date}>
            {cost != null ? <rect x={x - barWidth / 2} y={y} width={barWidth} height={B - y} rx="4" fill="#7775f4" opacity="0.9">
              <title>{`${fullDate(d.date)} · Custo: ${money(cost)}`}</title>
            </rect> : null}
            {cost != null ? <text x={x} y={y - 7} textAnchor="middle" fontSize="12" fontWeight="700" fill="#19365b">{`R$${Math.round(cost)}`}</text> : null}
            <text x={x} y="280" textAnchor="middle" fontSize="12" fill="#9aa5b7">{dateLabel(d.date)}</text>
          </g>
        );
      })}
      {average != null ? (
        <>
          <line x1={L} x2={R} y1={yFor(average)} y2={yFor(average)} stroke="#ff4f68" strokeWidth="1.5" strokeDasharray="6 5" />
          <text x={R - 2} y={yFor(average) - 5} textAnchor="end" fontSize="11" fill="#ff4f68">Média</text>
        </>
      ) : null}
    </Quadro>
  );
}

function accountKey(id: string) {
  return id.replace(/^act_/, "");
}

export function FeedbackMetricas({ accountId, nome }: { accountId: string; nome: string }) {
  const [dias, setDias] = useState<DailyCpaPoint[] | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const conversasPeriodo = (dias ?? []).reduce((total, d) => total + d.results, 0);
  const investimentoPeriodo = (dias ?? []).reduce((total, d) => total + d.spend, 0);
  const custoPeriodo = conversasPeriodo > 0 ? investimentoPeriodo / conversasPeriodo : null;

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch("/api/meta/daily-cpa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ accountIds: [accountId], days: 8, includeToday: true }),
        });
        const data = (await res.json()) as { error?: string; daily?: Record<string, DailyCpaPoint[]> };
        if (!res.ok || data.error) throw new Error(data.error ?? "Não foi possível carregar as métricas.");
        const entry = Object.entries(data.daily ?? {}).find(([id]) => accountKey(id) === accountKey(accountId));
        setDias(entry?.[1]?.slice(-8) ?? []);
      } catch (e) {
        if (!controller.signal.aborted) setErro((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setCarregando(false);
      }
    })();
    return () => controller.abort();
  }, [accountId]);

  return (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">2. Métricas recentes</h3>
        <p className="mt-0.5 text-xs text-zinc-500">Conversas e custo por resultado · últimos 7 dias + hoje</p>
      </div>
      {carregando ? <div className="rounded-lg border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-500">Carregando gráficos…</div> : null}
      {erro ? <div role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{erro}</div> : null}
      {!carregando && !erro && dias?.length ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <section className="rounded-xl border border-[#dce3ec] bg-white px-4 py-3 shadow-[0_3px_7px_rgba(15,23,42,0.12)]">
              <h3 className="text-sm font-semibold text-[#1c3458]">Conversas no período</h3>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[#1c3458]">{new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(conversasPeriodo)}</p>
            </section>
            <section className="rounded-xl border border-[#dce3ec] bg-white px-4 py-3 shadow-[0_3px_7px_rgba(15,23,42,0.12)]">
              <h3 className="text-sm font-semibold text-[#1c3458]">Custo por resultado no período</h3>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[#1c3458]">{custoPeriodo == null ? "—" : money(custoPeriodo)}</p>
            </section>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
            <ResultadoPorDia dias={dias} nome={nome} />
            <CustoPorResultado dias={dias} nome={nome} />
          </div>
        </>
      ) : null}
      {!carregando && !erro && !dias?.length ? <div className="rounded-lg border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-500">Ainda não há métricas diárias para esta conta.</div> : null}
    </section>
  );
}
