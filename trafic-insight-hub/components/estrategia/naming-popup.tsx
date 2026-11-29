"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Etapa 353: popup da auditoria de nomenclatura dos NOVOS (só aparece pro GESTOR, com as contas em que ele é o Responsável).
// Mostra o nome errado, a sugestão e os botões Ajustar / Aprovar todas. No horário de pico (08h–11h e 14h–16h) dá pra
// "Ajustar depois" — volta quando o pico acabar. Fora do pico é obrigatório: a tela fica travada até ajustar.

interface Pend {
  id: string;
  entity: "campaign" | "adset" | "ad";
  client_name: string | null;
  current_name: string;
  suggestion: string | null;
  problems: string[] | null;
  needs_input: boolean;
}

const LABEL: Record<Pend["entity"], string> = { campaign: "Campanha", adset: "Conjunto", ad: "Criativo" };
const ORDER: Pend["entity"][] = ["campaign", "adset", "ad"];
const POLL_MS = 5 * 60_000;
const canFix = (p: Pend) => !!p.suggestion && !p.needs_input;

export function NamingPopup() {
  const [items, setItems] = useState<Pend[]>([]);
  const [peak, setPeak] = useState(false);
  const [snoozed, setSnoozed] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dismissedInfo, setDismissedInfo] = useState("");
  const working = useRef(false);

  const load = useCallback(async () => {
    if (working.current) return;
    try {
      const d = await fetch("/api/naming/pending", { cache: "no-store" }).then((r) => r.json());
      if (!Array.isArray(d.items)) return;
      setItems(d.items as Pend[]);
      setPeak(!!d.peak);
      if (!d.peak) setSnoozed(false); // pico acabou: volta a ser obrigatório
    } catch {
      /* sem rede: tenta na próxima */
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  async function approve(ids: string[]) {
    if (ids.length === 0) return;
    working.current = true;
    setBusy((b) => new Set([...b, ...ids]));
    try {
      const d = await fetch("/api/naming/pending", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      }).then((r) => r.json());
      if (d.error) {
        setErrors((e) => ({ ...e, ...Object.fromEntries(ids.map((id) => [id, d.error as string])) }));
      } else {
        const res = (d.results ?? []) as Array<{ id: string; ok: boolean; error?: string }>;
        const ok = new Set(res.filter((r) => r.ok).map((r) => r.id));
        setItems((list) => list.filter((p) => !ok.has(p.id)));
        setErrors((e) => {
          const next = { ...e };
          for (const r of res) {
            if (r.ok) delete next[r.id];
            else next[r.id] = r.error ?? "Erro ao ajustar";
          }
          return next;
        });
      }
    } catch (e) {
      setErrors((er) => ({ ...er, ...Object.fromEntries(ids.map((id) => [id, (e as Error).message])) }));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        ids.forEach((id) => n.delete(id));
        return n;
      });
      working.current = false;
    }
  }

  const fixable = items.filter(canFix);
  const manualOnly = items.filter((p) => !canFix(p));
  // Só ajuste manual (sem sugestão completa): avisa, mas dá pra fechar até aparecer coisa nova.
  const manualKey = manualOnly.map((p) => p.id).join(",");
  const mustFix = fixable.length > 0 && !peak;
  const open = items.length > 0 && !(fixable.length > 0 ? snoozed && peak : dismissedInfo === manualKey);
  if (!open) return null;

  const grouped = ORDER.map((ent) => ({ ent, list: items.filter((p) => p.entity === ent) })).filter((g) => g.list.length > 0);
  const anyBusy = busy.size > 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Nomenclatura fora do padrão">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white text-zinc-900 shadow-2xl dark:bg-[#121722] dark:text-zinc-100">
        <div className="border-b border-zinc-200 px-5 py-3 dark:border-white/10">
          <h2 className="text-base font-semibold">✏️ Nomenclatura fora do padrão · {items.length} {items.length === 1 ? "item" : "itens"}</h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            {mustFix
              ? "Itens novos das suas contas estão fora do padrão. Ajuste pra continuar usando o Hub."
              : peak && fixable.length > 0
                ? "Horário de pico: dá pra ajustar depois. Quando o pico acabar, o ajuste fica obrigatório."
                : "Esses itens não têm sugestão completa — ajuste o nome direto no Gerenciador de Anúncios."}
          </p>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {grouped.map(({ ent, list }) => (
            <section key={ent}>
              <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                {LABEL[ent]}s · {list.length}
              </h3>
              <ul className="space-y-2">
                {list.map((p) => (
                  <li key={p.id} className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-white/10">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-zinc-500">{p.client_name}</span>
                      {canFix(p) ? (
                        <button
                          onClick={() => void approve([p.id])}
                          disabled={busy.has(p.id)}
                          className="shrink-0 rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          {busy.has(p.id) ? "Ajustando…" : "Ajustar"}
                        </button>
                      ) : (
                        <span className="shrink-0 text-[11px] text-amber-600">Ajustar no Gerenciador</span>
                      )}
                    </div>
                    <div className="grid gap-1 text-[13px]">
                      <div className="flex gap-2">
                        <span className="w-16 shrink-0 text-xs text-red-600">Errado</span>
                        <span className="min-w-0 break-words font-mono text-red-700 line-through decoration-red-300 dark:text-red-400">{p.current_name}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="w-16 shrink-0 text-xs text-emerald-600">Sugestão</span>
                        <span className="min-w-0 break-words font-mono text-emerald-700 dark:text-emerald-400">{p.suggestion ?? "—"}</span>
                      </div>
                    </div>
                    {p.problems && p.problems.length > 0 ? <p className="mt-1.5 text-[11px] text-zinc-500">{p.problems.join(" · ")}</p> : null}
                    {errors[p.id] ? <p className="mt-1 text-[11px] text-red-600">⚠ {errors[p.id]}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3 dark:border-white/10">
          {fixable.length === 0 ? (
            <button onClick={() => setDismissedInfo(manualKey)} className="rounded-md px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5">
              Entendi
            </button>
          ) : peak ? (
            <button
              onClick={() => setSnoozed(true)}
              disabled={anyBusy}
              className="rounded-md px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-white/5"
            >
              Ajustar depois
            </button>
          ) : null}
          {fixable.length > 0 ? (
            <button
              onClick={() => void approve(fixable.map((p) => p.id))}
              disabled={anyBusy}
              className="rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {anyBusy ? "Ajustando…" : `Aprovar todas (${fixable.length})`}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
