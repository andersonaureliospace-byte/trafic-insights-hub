"use client";

import { useMemo, useState } from "react";
import { Btn, Card, Pill } from "@/components/estrategia/ui";
import { loadOfferFlags, saveOfferFlags, type Cliente, type OfferFlags } from "@/components/estrategia/use-carteira";
import { offerStatuses, type OffersSummary, type OfferStatus } from "@/lib/offers/rule";
import type { Tone } from "@/lib/estrategia/calc";

// Dez/2026: "Ofertas de cada conta" — todas as contas numa lista só, com o que cada uma ANUNCIA e o status no retrato
// das ofertas (05h20 e 12h). EXAME/PROMO = a mesma marcação da ficha do cliente (offer_flags): marcar aqui vale lá.
// Conta com prioridade Inauguração: cobra só a INAUGURACAO (automático, pela prioridade da ficha).
// A auditoria "Oferta faltando" usa exatamente esta regra (lib/estrategia/auditorias/ofertas.ts).

export type CfgKind = "geral" | "exame" | "promo" | "inauguracao";
export type OffersSnap = Record<string, { at: string; summary: OffersSummary }>;

const STATUS_LABEL: Record<OfferStatus, string> = { ATIVO: "Ativa", INATIVO: "Desligada", INEXISTENTE: "Não existe no mês" };
const STATUS_TONE: Record<OfferStatus, Tone> = { ATIVO: "ok", INATIVO: "bad", INEXISTENTE: "bad" };
export const isInauguracao = (c: Cliente) => c.priority === "inauguracao";

// O que a conta precisa ter ativo + o que está faltando (mesma regra da auditoria).
export function ofertasDaConta(c: Cliente, f: OfferFlags | undefined, s: OffersSummary | undefined) {
  const st = s ? offerStatuses(s) : null;
  const wants: Record<CfgKind, boolean | null> = isInauguracao(c)
    ? { geral: false, exame: false, promo: false, inauguracao: true }
    : { geral: true, exame: f ? !!f.exame : null, promo: f ? !!f.promo : null, inauguracao: false };
  const missing = st ? (["geral", "exame", "promo", "inauguracao"] as CfgKind[]).filter((k) => wants[k] === true && st[k] !== "ATIVO") : [];
  return { st, wants, missing, undefinedFlags: !f && !isInauguracao(c) };
}

export function OfertasConfig({
  clientes,
  flags,
  setFlags,
  snap,
  ivsIds,
  initialSoFaltando,
}: {
  clientes: Cliente[];
  flags: Record<string, OfferFlags> | null;
  setFlags: (f: Record<string, OfferFlags>) => void;
  snap: OffersSnap;
  ivsIds: Set<string> | null;
  initialSoFaltando: boolean;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soFaltando, setSoFaltando] = useState(initialSoFaltando);
  const [q, setQ] = useState("");

  const all = useMemo(
    () => clientes.map((c) => ({ c, ...ofertasDaConta(c, flags?.[c.id], snap[c.id]?.summary) })),
    [clientes, flags, snap],
  );
  const rows = useMemo(() => {
    const termo = q.trim().toLocaleLowerCase("pt-BR");
    return all
      .filter((r) => !termo || r.c.name.toLocaleLowerCase("pt-BR").includes(termo) || (r.c.responsible ?? "").toLocaleLowerCase("pt-BR").includes(termo))
      .filter((r) => !soFaltando || r.missing.length > 0 || r.undefinedFlags)
      .sort((x, y) => Number(y.missing.length > 0) - Number(x.missing.length > 0) || x.c.name.localeCompare(y.c.name, "pt-BR"));
  }, [all, q, soFaltando]);

  const nFaltando = all.filter((r) => r.missing.length > 0).length;
  const nIndef = all.filter((r) => r.undefinedFlags).length;

  async function toggle(id: string, kind: "exame" | "promo", value: boolean) {
    setSaving(`${id}:${kind}`);
    setError(null);
    try {
      const latest = await loadOfferFlags(); // lê de novo antes de salvar (a ficha pode ter mudado)
      const cur = latest[id];
      const next: OfferFlags = { exame: cur ? !!cur.exame : false, promo: cur ? !!cur.promo : false, [kind]: value };
      const merged = { ...latest, [id]: next };
      await saveOfferFlags(merged);
      setFlags(merged);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  const StatusCell = ({ wants, status, isIvs }: { wants: boolean | null; status: OfferStatus | undefined; isIvs: boolean }) => {
    if (wants === false) return <span className="text-xs text-zinc-400">não cobra</span>;
    if (!isIvs) return <span className="text-xs text-zinc-400" title="O retrato de ofertas só lê contas IVS">sem retrato</span>;
    if (!status) return <span className="text-xs text-zinc-400">sem retrato</span>;
    return <Pill tone={wants === null && status !== "ATIVO" ? "off" : STATUS_TONE[status]}>{STATUS_LABEL[status]}</Pill>;
  };

  const Toggle = ({ id, kind, on, disabled }: { id: string; kind: "exame" | "promo"; on: boolean | null; disabled?: boolean }) => (
    <button
      type="button"
      role="switch"
      aria-checked={!!on}
      aria-label={`Anuncia ${kind.toUpperCase()}`}
      disabled={disabled || saving === `${id}:${kind}`}
      onClick={() => void toggle(id, kind, !on)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${on ? "bg-blue-600" : on === null ? "bg-red-400/60" : "bg-zinc-300 dark:bg-white/15"}`}
      title={on === null ? "Ainda não definido — clique pra marcar que anuncia" : on ? "Anuncia — clique pra marcar que não anuncia" : "Não anuncia — clique pra marcar que anuncia"}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : "translate-x-0.5"}`} />
    </button>
  );

  const GRID = "grid grid-cols-[minmax(200px,1.5fr)_repeat(4,minmax(130px,1fr))] items-center gap-4";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Ligue o interruptor das ofertas que cada conta <b>anuncia</b>. GERAL vale pra todas. Conta com prioridade <b>Inauguração</b> é cobrada
        só pela INAUGURACAO (automático). É a mesma marcação da ficha do cliente. A auditoria <b>Oferta faltando</b> (08h e 13h) avisa quando falta
        uma oferta ativa.
      </p>
      {error ? <Card className="p-3 text-sm text-red-700 dark:text-red-300">Não foi possível salvar: {error}</Card> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSoFaltando(!soFaltando)}
          aria-pressed={soFaltando}
          className={`h-9 rounded-lg border px-3 text-sm font-medium transition-colors ${soFaltando ? "border-blue-600 bg-blue-600 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"}`}
        >
          Só com pendência · {nFaltando + nIndef}
        </button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar conta ou responsável…" aria-label="Pesquisar" className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm sm:w-72 dark:border-white/10 dark:bg-[#14223F]" />
        <span className="ml-auto text-xs text-zinc-500">
          {nFaltando} conta(s) com oferta faltando{nIndef ? ` · ${nIndef} sem marcação` : ""}
        </span>
      </div>

      {!flags || !ivsIds ? (
        <Card className="p-8 text-center text-sm text-zinc-500">Carregando…</Card>
      ) : rows.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 p-8 text-center text-sm text-zinc-500">
          {soFaltando ? "Nenhuma pendência ✅" : "Nenhuma conta encontrada."}
          {soFaltando || q ? <Btn small onClick={() => { setSoFaltando(false); setQ(""); }}>Limpar filtros</Btn> : null}
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <div className="min-w-[880px]">
            <div className={`${GRID} border-b border-zinc-200 px-4 py-2.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:border-white/10`}>
              <span>Conta</span>
              <span>Geral</span>
              <span>Promo · anuncia?</span>
              <span>Exame · anuncia?</span>
              <span>Inauguração</span>
            </div>
            <div className="divide-y divide-zinc-200 dark:divide-white/10">
              {rows.map(({ c, st, wants, missing, undefinedFlags }) => {
                const isIvs = ivsIds.has(c.id);
                const inaug = isInauguracao(c);
                return (
                  <div key={c.id} className={`${GRID} relative px-4 py-3`}>
                    {missing.length ? <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-red-500" /> : null}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold" title={c.name}>{c.name}</span>
                        {inaug ? <span className="shrink-0 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 uppercase dark:text-orange-300">Inauguração</span> : null}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {c.responsible ?? "Sem responsável"}
                        {undefinedFlags ? <span className="ml-1 font-semibold text-red-600 dark:text-red-400">· marcar ofertas</span> : null}
                        {missing.length ? <span className="ml-1 font-semibold text-red-600 dark:text-red-400">· faltando {missing.map((m) => m.toUpperCase()).join(", ")}</span> : null}
                      </div>
                    </div>
                    <div><StatusCell wants={wants.geral} status={st?.geral} isIvs={isIvs} /></div>
                    <div className="flex items-center gap-2">
                      <Toggle id={c.id} kind="promo" on={flags[c.id] ? !!flags[c.id].promo : null} disabled={inaug} />
                      <StatusCell wants={wants.promo} status={st?.promo} isIvs={isIvs} />
                    </div>
                    <div className="flex items-center gap-2">
                      <Toggle id={c.id} kind="exame" on={flags[c.id] ? !!flags[c.id].exame : null} disabled={inaug} />
                      <StatusCell wants={wants.exame} status={st?.exame} isIvs={isIvs} />
                    </div>
                    <div><StatusCell wants={wants.inauguracao} status={st?.inauguracao} isIvs={isIvs} /></div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}
      <p className="text-xs text-zinc-500">
        Status pelo retrato das ofertas (05h20 e 12h): <b>Ativa</b> = tem conjunto ligado com anúncio ligado · <b>Desligada</b> = rodou no mês mas está
        desligada · <b>Não existe no mês</b> = nenhum conjunto com esse nome no mês. Interruptor vermelho = ainda não marcado.
      </p>
    </div>
  );
}
