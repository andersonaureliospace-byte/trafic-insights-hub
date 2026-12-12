"use client";

import { useMemo, useState } from "react";
import { Btn, Card, Pill } from "@/components/estrategia/ui";
import { loadOfferFlags, saveOfferFlags, type Cliente, type OfferFlags } from "@/components/estrategia/use-carteira";
import type { OffersSummary, OfferStatus } from "@/lib/offers/rule";
import { anunciaExame, ofertasFaltando, ofertasObrigatorias, type ObrigKind } from "@/lib/offers/obrigatorias";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import type { Tone } from "@/lib/estrategia/calc";

// Dez/2026: "Ofertas de cada conta" — todas as contas numa lista só, com o status de cada oferta no retrato das ofertas
// (05h20 e 12h) e o que está faltando. Regra (lib/offers/obrigatorias.ts): GERAL e PROMO obrigatórias pra todas;
// EXAME obrigatória por padrão (o interruptor desliga nas contas que não anunciam — é a mesma marcação da ficha);
// conta em Inauguração cobra só INAUGURACAO. "Avisar gestor" manda na hora no WhatsApp pessoal do responsável.

export type CfgKind = ObrigKind;
export type OffersSnap = Record<string, { at: string; summary: OffersSummary }>;

const STATUS_LABEL: Record<OfferStatus, string> = { ATIVO: "Ativa", INATIVO: "Desligada", INEXISTENTE: "Não existe no mês" };
const STATUS_TONE: Record<OfferStatus, Tone> = { ATIVO: "ok", INATIVO: "bad", INEXISTENTE: "bad" };
export const isInauguracao = (c: Cliente) => c.priority === "inauguracao";

// O que a conta precisa ter ativo + o que está faltando (mesma regra da auditoria).
export function ofertasDaConta(c: Cliente, f: OfferFlags | undefined, s: OffersSummary | undefined) {
  const obrig = new Set(ofertasObrigatorias(c.priority, f));
  const wants = Object.fromEntries((["geral", "promo", "exame", "inauguracao"] as CfgKind[]).map((k) => [k, obrig.has(k)])) as Record<CfgKind, boolean>;
  const { status, missing } = ofertasFaltando(s, c.priority, f);
  return { st: status, wants, missing };
}

export function OfertasConfig({
  clientes,
  flags,
  setFlags,
  snap,
  ivsIds,
  initialSoFaltando,
  onNotice,
}: {
  clientes: Cliente[];
  flags: Record<string, OfferFlags> | null;
  setFlags: (f: Record<string, OfferFlags>) => void;
  snap: OffersSnap;
  ivsIds: Set<string> | null;
  initialSoFaltando: boolean;
  onNotice: (msg: string) => void;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [soFaltando, setSoFaltando] = useState(initialSoFaltando);
  const [q, setQ] = useState("");

  const all = useMemo(() => clientes.map((c) => ({ c, ...ofertasDaConta(c, flags?.[c.id], snap[c.id]?.summary) })), [clientes, flags, snap]);
  const rows = useMemo(() => {
    const termo = q.trim().toLocaleLowerCase("pt-BR");
    return all
      .filter((r) => !termo || r.c.name.toLocaleLowerCase("pt-BR").includes(termo) || (r.c.responsible ?? "").toLocaleLowerCase("pt-BR").includes(termo))
      .filter((r) => !soFaltando || r.missing.length > 0)
      .sort((x, y) => Number(y.missing.length > 0) - Number(x.missing.length > 0) || x.c.name.localeCompare(y.c.name, "pt-BR"));
  }, [all, q, soFaltando]);
  const nFaltando = all.filter((r) => r.missing.length > 0).length;

  async function toggleExame(id: string, value: boolean) {
    setSaving(id);
    setError(null);
    try {
      const latest = await loadOfferFlags(); // lê de novo antes de salvar (a ficha pode ter mudado)
      const merged = { ...latest, [id]: { exame: value, promo: true } };
      await saveOfferFlags(merged);
      setFlags(merged);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  async function avisar(c: Cliente) {
    setSending(c.id);
    setError(null);
    try {
      const r = await fetch("/api/estrategia/ofertas/avisar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: c.id }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      setSent((cur) => new Set(cur).add(c.id));
      onNotice(`Aviso enviado no WhatsApp de ${r.to} (${c.name}).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(null);
    }
  }

  const StatusCell = ({ wants, status, isIvs }: { wants: boolean; status: OfferStatus | undefined; isIvs: boolean }) => {
    if (!isIvs || !status) return <span className="text-xs text-zinc-400" title="O retrato de ofertas só lê contas IVS">sem retrato</span>;
    if (!wants) return status === "ATIVO" ? <Pill tone="off">Ativa</Pill> : <span className="text-xs text-zinc-400">não cobra</span>;
    return <Pill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Pill>;
  };

  const GRID = "grid grid-cols-[minmax(210px,1.5fr)_repeat(4,minmax(120px,1fr))_minmax(120px,0.8fr)] items-center gap-4";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        <b>GERAL</b> e <b>PROMO</b> são obrigatórias pra todas as contas. <b>EXAME</b> também — desligue o interruptor só nas contas que não anunciam Exame
        (é a mesma marcação da ficha). Conta em <b>Inauguração</b> é cobrada só pela INAUGURACAO. A auditoria <b>Oferta faltando</b> avisa às 08h e 13h;
        o botão <b>Avisar gestor</b> manda na hora no WhatsApp dele.
      </p>
      {error ? (
        <Card className="flex items-start justify-between gap-3 p-3 text-sm text-red-700 dark:text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Fechar aviso" className="text-xs opacity-70 hover:opacity-100">✕</button>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSoFaltando(!soFaltando)}
          aria-pressed={soFaltando}
          className={`h-9 rounded-lg border px-3 text-sm font-medium transition-colors ${soFaltando ? "border-blue-600 bg-blue-600 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"}`}
        >
          Só com oferta faltando · {nFaltando}
        </button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar conta ou responsável…" aria-label="Pesquisar" className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm sm:w-72 dark:border-white/10 dark:bg-[#14223F]" />
      </div>

      {!flags || !ivsIds ? (
        <Card className="p-8 text-center text-sm text-zinc-500">Carregando…</Card>
      ) : rows.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 p-8 text-center text-sm text-zinc-500">
          {soFaltando ? "Nenhuma oferta faltando ✅" : "Nenhuma conta encontrada."}
          {soFaltando || q ? <Btn small onClick={() => { setSoFaltando(false); setQ(""); }}>Limpar filtros</Btn> : null}
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <div className="min-w-[960px]">
            <div className={`${GRID} border-b border-zinc-200 px-4 py-2.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:border-white/10`}>
              <span>Conta</span>
              <span>Geral</span>
              <span>Promo</span>
              <span>Exame · anuncia?</span>
              <span>Inauguração</span>
              <span className="text-right">Gestor</span>
            </div>
            <div className="divide-y divide-zinc-200 dark:divide-white/10">
              {rows.map(({ c, st, wants, missing }) => {
                const isIvs = ivsIds.has(c.id);
                const inaug = isInauguracao(c);
                const exameOn = anunciaExame(flags[c.id]);
                return (
                  <div key={c.id} className={`${GRID} relative px-4 py-3`}>
                    {missing.length ? <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-red-500" /> : null}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <a href={adsManagerUrl(c.id)} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" className="truncate font-semibold hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                          {c.name} <span className="text-xs text-zinc-400">↗</span>
                        </a>
                        {inaug ? <span className="shrink-0 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 uppercase dark:text-orange-300">Inauguração</span> : null}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {c.responsible ?? "Sem responsável"}
                        {missing.length ? <span className="ml-1 font-semibold text-red-600 dark:text-red-400">· faltando {missing.map((m) => m.toUpperCase()).join(", ")}</span> : null}
                      </div>
                    </div>
                    <div><StatusCell wants={wants.geral} status={st?.geral} isIvs={isIvs} /></div>
                    <div><StatusCell wants={wants.promo} status={st?.promo} isIvs={isIvs} /></div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={exameOn}
                        aria-label="Anuncia EXAME"
                        disabled={inaug || saving === c.id}
                        onClick={() => void toggleExame(c.id, !exameOn)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${exameOn ? "bg-blue-600" : "bg-zinc-300 dark:bg-white/15"}`}
                        title={exameOn ? "Anuncia Exame — clique se esta conta NÃO anuncia" : "Não anuncia Exame — clique pra voltar a cobrar"}
                      >
                        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${exameOn ? "translate-x-4" : "translate-x-0.5"}`} />
                      </button>
                      <StatusCell wants={wants.exame} status={st?.exame} isIvs={isIvs} />
                    </div>
                    <div><StatusCell wants={wants.inauguracao} status={st?.inauguracao} isIvs={isIvs} /></div>
                    <div className="text-right">
                      {missing.length ? (
                        <Btn small primary={!sent.has(c.id)} onClick={() => void avisar(c)} disabled={sending === c.id || !c.responsible} title={c.responsible ? `Manda no WhatsApp de ${c.responsible} o que está faltando` : "Conta sem responsável na ficha"}>
                          {sending === c.id ? "Enviando…" : sent.has(c.id) ? "Avisado ✓" : "Avisar gestor"}
                        </Btn>
                      ) : (
                        <span className="text-xs text-zinc-400">—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}
      <p className="text-xs text-zinc-500">
        Status pelo retrato das ofertas (05h20 e 12h): <b>Ativa</b> = tem conjunto ligado com anúncio ligado · <b>Desligada</b> = rodou no mês mas está
        desligada · <b>Não existe no mês</b> = nenhum conjunto com esse tipo no começo do nome no mês. Clique no nome da conta pra abrir o Gerenciador.
      </p>
    </div>
  );
}
