"use client";

import { useEffect, useMemo, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import type { Cliente } from "@/components/estrategia/use-carteira";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Dez/2026: tela exclusiva de nomenclatura dentro de Ofertas — lista todos os conjuntos ativos que não começam com
// GERAL, PROMO ou EXAME, agrupados por conta. Pra cada um: escolher a oferta (vem a sugestão marcada), ver como o
// nome vai ficar, aplicar um a um, editar à mão ou marcar vários e aplicar juntos (confirmação em 2 cliques).

export type OfferKind = "geral" | "promo" | "exame" | "inauguracao";
export type PendingAdset = { id: string; name: string; campaignName: string | null; managerUrl: string; suggestedKind: OfferKind; suggestedName: string };
export type NamingAccount = { id: string; name: string; pending: PendingAdset[] };

const KINDS: Array<{ id: OfferKind; label: string; on: string }> = [
  { id: "geral", label: "GERAL", on: "bg-blue-600 text-white" },
  { id: "promo", label: "PROMO", on: "bg-violet-600 text-white" },
  { id: "exame", label: "EXAME", on: "bg-teal-600 text-white" },
  { id: "inauguracao", label: "INAUGURACAO", on: "bg-orange-500 text-white" },
];

const nameWith = (kind: OfferKind, name: string) => `${kind.toUpperCase()} | ${name.trim()}`;

// Dez/2026: erros conhecidos da Meta traduzidos pro que fazer.
export function explainMetaError(msg: string): string {
  const tos = /terms haven.t been accepted/i.test(msg) ? msg.match(/https:\/\/www\.facebook\.com\/customaudiences\/[^\s)]+/)?.[0] : null;
  if (tos) {
    return `A Meta bloqueou a edição: este conjunto usa público de lista de clientes/semelhante e os termos de Público Personalizado desta conta ainda não foram aceitos. Abra ${tos.replace(/\.$/, "")} logado com o seu perfil, aceite e aplique de novo.`;
  }
  return msg;
}

function IconSearch() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function OfertasNomenclatura({
  accounts,
  clientes,
  initialQuery,
  busy,
  rescanningId,
  onRescan,
  onRenamed,
  onNotice,
  onError,
}: {
  accounts: NamingAccount[];
  clientes: Map<string, Cliente>;
  initialQuery: string;
  busy: boolean;
  rescanningId: string | null;
  onRescan: (accountId: string) => Promise<void>;
  onRenamed: (done: Array<{ accountId: string; adsetId: string }>) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string | null) => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [kindFilter, setKindFilter] = useState<OfferKind | "todos">("todos");
  const [chosen, setChosen] = useState<Record<string, OfferKind>>({}); // escolha manual da oferta (sobrepõe a sugestão)
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failures, setFailures] = useState<Array<{ accountName: string; adsetName: string; error: string }>>([]);

  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 5000);
    return () => clearTimeout(t);
  }, [confirm]);

  const keyOf = (accountId: string, adsetId: string) => `${accountId}:${adsetId}`;
  const kindOf = (accountId: string, a: PendingAdset) => chosen[keyOf(accountId, a.id)] ?? a.suggestedKind;

  const all = useMemo(() => accounts.flatMap((acc) => acc.pending.map((a) => ({ acc, a }))), [accounts]);
  const counts = useMemo(() => {
    const c: Record<OfferKind | "todos", number> = { todos: all.length, geral: 0, promo: 0, exame: 0, inauguracao: 0 };
    for (const { acc, a } of all) c[chosen[keyOf(acc.id, a.id)] ?? a.suggestedKind]++;
    return c;
  }, [all, chosen]);

  const groups = useMemo(() => {
    const termo = q.trim().toLocaleLowerCase("pt-BR");
    return accounts
      .map((acc) => {
        const accMatch = acc.name.toLocaleLowerCase("pt-BR").includes(termo) || (clientes.get(acc.id)?.responsible ?? "").toLocaleLowerCase("pt-BR").includes(termo);
        const items = acc.pending.filter((a) => {
          if (kindFilter !== "todos" && (chosen[keyOf(acc.id, a.id)] ?? a.suggestedKind) !== kindFilter) return false;
          if (!termo || accMatch) return true;
          return a.name.toLocaleLowerCase("pt-BR").includes(termo) || (a.campaignName ?? "").toLocaleLowerCase("pt-BR").includes(termo);
        });
        return { acc, items };
      })
      .filter((g) => g.items.length > 0)
      .sort((x, y) => y.items.length - x.items.length || x.acc.name.localeCompare(y.acc.name, "pt-BR"));
  }, [accounts, q, kindFilter, chosen, clientes]);

  const visibleKeys = useMemo(() => groups.flatMap((g) => g.items.map((a) => keyOf(g.acc.id, a.id))), [groups]);
  const selVisible = visibleKeys.filter((k) => selected.has(k));
  const allVisibleSelected = visibleKeys.length > 0 && selVisible.length === visibleKeys.length;
  const lock = busy || running || !!savingKey;

  function toggle(key: string) {
    setSelected((cur) => {
      const n = new Set(cur);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  function toggleAllVisible() {
    setSelected((cur) => {
      const n = new Set(cur);
      if (allVisibleSelected) visibleKeys.forEach((k) => n.delete(k));
      else visibleKeys.forEach((k) => n.add(k));
      return n;
    });
  }

  async function renameOne(accountId: string, adset: PendingAdset, name: string) {
    const key = keyOf(accountId, adset.id);
    setSavingKey(key);
    onError(null);
    try {
      const response = await fetch("/api/estrategia/ofertas/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId, adsetId: adset.id, name }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "Não foi possível alterar o conjunto.");
      setEditingKey(null);
      setSelected((cur) => { const n = new Set(cur); n.delete(key); return n; });
      onNotice(`Conjunto renomeado no Gerenciador: ${result.name}`);
      await onRescan(accountId);
    } catch (cause) {
      onError(explainMetaError((cause as Error).message));
    } finally {
      setSavingKey(null);
    }
  }

  async function applySelected() {
    const items = groups.flatMap((g) => g.items
      .filter((a) => selected.has(keyOf(g.acc.id, a.id)))
      .map((a) => ({
        accountId: g.acc.id,
        adsetId: a.id,
        expectedName: a.name,
        name: nameWith(kindOf(g.acc.id, a), a.name),
        accountName: g.acc.name,
        adsetName: a.name,
      })));
    if (!items.length) return;
    if (!confirm) { setConfirm(true); return; }
    setConfirm(false);
    setRunning(true);
    setProgress(0);
    setFailures([]);
    onError(null);
    try {
      const outcomes: Array<{ accountId: string; adsetId: string; ok: boolean; error?: string }> = [];
      for (let start = 0; start < items.length; start += 50) {
        const batch = items.slice(start, start + 50);
        try {
          const response = await fetch("/api/estrategia/ofertas/rename/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: batch.map(({ accountId, adsetId, expectedName, name }) => ({ accountId, adsetId, expectedName, name })) }),
          });
          const result = await response.json();
          if (!response.ok || result.error) throw new Error(result.error || "Não foi possível aplicar este lote.");
          outcomes.push(...(result.results as typeof outcomes));
          setProgress(Math.min(start + batch.length, items.length));
        } catch (cause) {
          outcomes.push(...batch.map((i) => ({ accountId: i.accountId, adsetId: i.adsetId, ok: false, error: `Este lote não foi concluído: ${(cause as Error).message}` })));
          break;
        }
      }
      const ok = outcomes.filter((o) => o.ok);
      const bad = outcomes.filter((o) => !o.ok);
      onRenamed(ok.map(({ accountId, adsetId }) => ({ accountId, adsetId })));
      setSelected((cur) => { const n = new Set(cur); ok.forEach((o) => n.delete(keyOf(o.accountId, o.adsetId))); return n; });
      const labels = new Map(items.map((i) => [keyOf(i.accountId, i.adsetId), i] as const));
      setFailures(bad.map((o) => {
        const l = labels.get(keyOf(o.accountId, o.adsetId));
        return { accountName: l?.accountName ?? o.accountId, adsetName: l?.adsetName ?? o.adsetId, error: explainMetaError(o.error ?? "Não foi possível renomear.") };
      }));
      onNotice(ok.length ? `${ok.length} conjunto(s) renomeado(s) no Gerenciador.${bad.length ? ` ${bad.length} falharam (detalhes abaixo).` : ""}` : "Nenhum conjunto foi renomeado. Veja os motivos abaixo.");
    } finally {
      setRunning(false);
    }
  }

  if (!all.length) {
    return (
      <Card className="flex flex-col items-center gap-2 p-10 text-center">
        <span className="text-3xl" aria-hidden>✅</span>
        <span className="text-base font-semibold">Nomenclatura em dia</span>
        <span className="text-sm text-zinc-500">Todos os conjuntos ativos começam com GERAL, PROMO, EXAME ou INAUGURACAO.</span>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Regra combinada: o nome de todo conjunto começa com <b>GERAL</b>, <b>PROMO</b>, <b>EXAME</b> ou <b>INAUGURACAO</b>. Abaixo estão os {all.length} conjuntos ativos fora da regra.
        A oferta sugerida já vem marcada — troque se estiver errada e confira como o nome vai ficar antes de aplicar.
      </p>

      {failures.length ? (
        <Card className="max-h-60 divide-y divide-amber-500/20 overflow-y-auto border-amber-500/30 p-3 text-sm">
          <div className="flex items-center justify-between pb-2 font-semibold text-amber-800 dark:text-amber-200">
            <span>Conjuntos que não foram renomeados · {failures.length}</span>
            <button type="button" onClick={() => setFailures([])} aria-label="Fechar lista" className="text-xs opacity-70 hover:opacity-100">✕</button>
          </div>
          {failures.map((f, i) => (
            <div key={`${f.accountName}:${f.adsetName}:${i}`} className="py-2">
              <div className="font-medium">{f.accountName} · {f.adsetName}</div>
              <div className="text-xs text-amber-700 dark:text-amber-300">{f.error}</div>
            </div>
          ))}
        </Card>
      ) : null}

      {/* Barra fixa no topo da lista: seleção, filtro por oferta, busca e ação em massa. */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white/95 px-3 py-2.5 backdrop-blur dark:border-white/10 dark:bg-[#0D1830]/95">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} className="h-4 w-4 accent-blue-600" aria-label="Selecionar todos os conjuntos visíveis" />
          Selecionar todos
        </label>
        <div role="group" aria-label="Filtrar pela oferta" className="flex rounded-lg bg-zinc-100 p-0.5 text-sm dark:bg-[#14223F]">
          {([{ id: "todos", label: "Todos" }, ...KINDS] as Array<{ id: OfferKind | "todos"; label: string }>).map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKindFilter(k.id)}
              aria-pressed={kindFilter === k.id}
              className={`h-8 rounded-md px-2.5 font-medium transition-colors ${kindFilter === k.id ? "bg-white text-zinc-900 shadow-sm dark:bg-[#0D1830] dark:text-white" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"}`}
            >
              {k.id === "todos" ? "Todos" : k.label.charAt(0) + k.label.slice(1).toLowerCase()} · {counts[k.id]}
            </button>
          ))}
        </div>
        <label className="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 sm:max-w-72 dark:border-white/10 dark:bg-[#14223F]">
          <span className="text-zinc-400"><IconSearch /></span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Conta, responsável, conjunto ou campanha…" aria-label="Pesquisar" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400" />
          {q ? <button type="button" onClick={() => setQ("")} aria-label="Limpar pesquisa" className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">✕</button> : null}
        </label>
        <div className="ml-auto flex items-center gap-2">
          {confirm ? <Btn small onClick={() => setConfirm(false)}>Cancelar</Btn> : null}
          <button
            type="button"
            onClick={() => void applySelected()}
            disabled={lock || selVisible.length === 0}
            className={`inline-flex h-9 items-center rounded-lg px-3 text-sm font-semibold transition-colors disabled:opacity-40 ${confirm ? "bg-red-600 text-white hover:bg-red-700" : "bg-blue-600 text-white hover:bg-blue-700"}`}
          >
            {running ? `Renomeando ${progress}/${selVisible.length}…` : confirm ? `Confirmar: renomear ${selVisible.length} no Gerenciador` : `Aplicar selecionados (${selVisible.length})`}
          </button>
        </div>
      </div>

      {groups.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 p-8 text-center text-sm text-zinc-500">
          Nada encontrado com esse filtro.
          <Btn small onClick={() => { setQ(""); setKindFilter("todos"); }}>Limpar filtros</Btn>
        </Card>
      ) : null}

      {groups.map(({ acc, items }) => (
        <Card key={acc.id} className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-white/10">
            <div className="min-w-0">
              <a href={adsManagerUrl(acc.id)} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" className="font-display font-bold hover:text-blue-700 hover:underline dark:hover:text-blue-300">{acc.name} <span className="text-xs font-normal text-zinc-400">↗</span></a>
              <span className="ml-2 text-xs text-zinc-500">{clientes.get(acc.id)?.responsible ?? "Sem responsável"} · {items.length} conjunto(s)</span>
            </div>
            <button
              type="button"
              onClick={() => void onRescan(acc.id)}
              disabled={rescanningId === acc.id || lock}
              className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-40 dark:text-blue-300"
              title="Lê só esta conta de novo na Meta"
            >
              {rescanningId === acc.id ? "Lendo…" : "↻ Ler conta de novo"}
            </button>
          </div>
          <ul className="divide-y divide-zinc-200 dark:divide-white/10">
            {items.map((a) => {
              const key = keyOf(acc.id, a.id);
              const kind = kindOf(acc.id, a);
              const editing = editingKey === key;
              const isSel = selected.has(key);
              return (
                <li key={a.id} className={`flex gap-3 px-4 py-3 transition-colors ${isSel ? "bg-blue-500/5" : ""}`}>
                  <input type="checkbox" checked={isSel} onChange={() => toggle(key)} className="mt-1 h-4 w-4 shrink-0 accent-blue-600" aria-label={`Selecionar ${a.name}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="break-words text-sm font-medium">{a.name}</div>
                        {a.campaignName ? <div className="mt-0.5 break-words text-xs text-zinc-500">Campanha: {a.campaignName}</div> : null}
                      </div>
                      <a href={a.managerUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Abrir no Gerenciador ↗</a>
                    </div>

                    {editing ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          autoFocus
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && editName.trim()) void renameOne(acc.id, a, editName);
                            if (e.key === "Escape") setEditingKey(null);
                          }}
                          aria-label={`Novo nome para ${a.name}`}
                          className="h-8 min-w-[240px] flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]"
                        />
                        <Btn primary small onClick={() => void renameOne(acc.id, a, editName)} disabled={savingKey === key || running || !editName.trim()}>{savingKey === key ? "Salvando…" : "Salvar (Enter)"}</Btn>
                        <Btn small onClick={() => setEditingKey(null)} disabled={savingKey === key}>Cancelar (Esc)</Btn>
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <div role="radiogroup" aria-label="Oferta do conjunto" className="flex overflow-hidden rounded-lg border border-zinc-300 text-xs font-bold dark:border-white/10">
                          {KINDS.map((k) => (
                            <button
                              key={k.id}
                              type="button"
                              role="radio"
                              aria-checked={kind === k.id}
                              onClick={() => setChosen((c) => ({ ...c, [key]: k.id }))}
                              className={`h-7 px-2.5 transition-colors ${kind === k.id ? k.on : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5"}`}
                            >
                              {k.label}
                            </button>
                          ))}
                        </div>
                        {kind === a.suggestedKind ? <span className="text-[11px] text-zinc-400">sugerido</span> : <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-300">trocado por você</span>}
                        <span className="text-xs text-zinc-500">Vai ficar:</span>
                        <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs break-all dark:bg-white/5">{nameWith(kind, a.name)}</code>
                      </div>
                    )}

                    {!editing ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Btn primary small onClick={() => void renameOne(acc.id, a, nameWith(kind, a.name))} disabled={lock}>{savingKey === key ? "Aplicando…" : `Aplicar ${kind.toUpperCase()}`}</Btn>
                        <Btn small onClick={() => { setEditingKey(key); setEditName(nameWith(kind, a.name)); }} disabled={lock}>Editar à mão</Btn>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}
