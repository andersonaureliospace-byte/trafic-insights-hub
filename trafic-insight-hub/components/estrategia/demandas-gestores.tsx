"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { PageHeader } from "./shell";
import { Btn, Card, ago } from "./ui";

// Dez/2026: Relacionamento → Demandas. O que foi pedido aos gestores (Avisar gestores / Ofertas → Avisar gestor) vira
// demanda com alvo; a API da Meta confere no botão "Conferir" e sozinha todo dia por volta das 16h.

type Tipo = "invest_baixo" | "invest_diario" | "invest_acima" | "oferta" | "cpa";
interface Demanda {
  id: string;
  ad_account_id: string;
  client_name: string | null;
  responsavel: string | null;
  tipo: Tipo;
  titulo: string;
  status: "aberta" | "concluida" | "cancelada";
  resultado: string | null;
  conferido_em: string | null;
  concluido_em: string | null;
  concluido_por: string | null;
  created_at: string;
}
type Filtro = "aberta" | "concluida" | "todas";

const TIPO: Record<Tipo, { label: string; cor: string }> = {
  invest_baixo: { label: "Investimento mensal baixo", cor: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  invest_diario: { label: "Investimento diário baixo", cor: "bg-orange-500/15 text-orange-700 dark:text-orange-300" },
  invest_acima: { label: "Investimento acima da meta", cor: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  oferta: { label: "Oferta sem criativo", cor: "bg-violet-500/15 text-violet-700 dark:text-violet-300" },
  cpa: { label: "CPA alto", cor: "bg-red-500/15 text-red-700 dark:text-red-300" },
};
const SEM = "Sem responsável";

async function post(body: Record<string, unknown>) {
  const txt = await fetch("/api/estrategia/demandas-gestores", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.text());
  let d: Record<string, unknown> & { error?: string };
  try {
    d = JSON.parse(txt);
  } catch {
    throw new Error("O servidor demorou demais. Tente de novo.");
  }
  if (d.error) throw new Error(d.error);
  return d;
}

export function DemandasGestoresTela() {
  const [lista, setLista] = useState<Demanda[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("aberta");
  const [gestor, setGestor] = useState("");
  const [conferindo, setConferindo] = useState<string | null>(null); // "todas" ou id

  const carregar = useCallback(async () => {
    try {
      const d = await fetch("/api/estrategia/demandas-gestores", { cache: "no-store" }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setLista(d.demandas ?? []);
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga da lista ao abrir
    void carregar();
  }, [carregar]);

  const todas = useMemo(() => lista ?? [], [lista]);
  const gestores = useMemo(() => [...new Set(todas.map((d) => d.responsavel ?? SEM))].sort((a, b) => a.localeCompare(b, "pt-BR")), [todas]);
  const doGestor = todas.filter((d) => !gestor || (d.responsavel ?? SEM) === gestor);
  const abertas = doGestor.filter((d) => d.status === "aberta");
  const concluidas = doGestor.filter((d) => d.status === "concluida");
  const visiveis = filtro === "aberta" ? abertas : filtro === "concluida" ? concluidas : doGestor.filter((d) => d.status !== "cancelada");
  const grupos = useMemo(() => {
    const m = new Map<string, Demanda[]>();
    for (const d of visiveis) m.set(d.responsavel ?? SEM, [...(m.get(d.responsavel ?? SEM) ?? []), d]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [visiveis]);

  async function conferir(ids?: string[]) {
    setConferindo(ids?.length === 1 ? ids[0] : "todas");
    setMsg(null);
    setErro(null);
    let concluidasAgora = 0;
    const erros: string[] = [];
    try {
      for (let volta = 0; volta < 30; volta++) {
        const r = (await post({ acao: "conferir", ids })) as { concluidas?: unknown[]; erros?: string[]; faltam?: number };
        concluidasAgora += (r.concluidas ?? []).length;
        erros.push(...(r.erros ?? []));
        if (!r.faltam) break;
        setMsg(`Conferindo… faltam ${r.faltam}`);
      }
      setMsg(`✓ Conferido. ${concluidasAgora} demanda${concluidasAgora === 1 ? "" : "s"} concluída${concluidasAgora === 1 ? "" : "s"}${erros.length ? ` · ${erros.length} não deu pra conferir` : ""}.`);
    } catch (e) {
      setErro((e as Error).message);
    }
    setConferindo(null);
    void carregar();
  }

  async function acao(id: string, a: "concluir" | "cancelar" | "reabrir") {
    try {
      await post({ acao: a, id });
      void carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  const tab = (k: Filtro, label: string, n?: number) => (
    <button
      key={k}
      onClick={() => setFiltro(k)}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${filtro === k ? "bg-blue-600 text-white" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5"}`}
    >
      {label}
      {n != null ? ` (${n})` : ""}
    </button>
  );

  return (
    <div>
      <PageHeader title="Demandas" sub="O que foi pedido aos gestores. A API da Meta confere no botão e sozinha todo dia por volta das 16h." />
      <div className="space-y-4 p-4 lg:p-6">
        <Card className="flex flex-wrap items-center gap-2 p-3">
          <div className="flex gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-[#14223F]">
            {tab("aberta", "Abertas", abertas.length)}
            {tab("concluida", "Concluídas", concluidas.length)}
            {tab("todas", "Todas")}
          </div>
          <select
            value={gestor}
            onChange={(e) => setGestor(e.target.value)}
            aria-label="Gestor"
            className="h-9 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
          >
            <option value="">Todos os gestores</option>
            {gestores.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <div className="ml-auto flex items-center gap-2">
            {msg ? <span className="text-sm text-zinc-500">{msg}</span> : null}
            <Btn primary onClick={() => void conferir(gestor ? abertas.map((d) => d.id) : undefined)} disabled={!!conferindo || !abertas.length}>
              {conferindo === "todas" ? "Conferindo…" : `🔄 Conferir abertas (${abertas.length})`}
            </Btn>
          </div>
        </Card>

        {erro ? <div className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
        {lista == null && !erro ? <div className="text-sm text-zinc-500">Carregando…</div> : null}
        {lista != null && !visiveis.length ? (
          <Card className="p-8 text-center text-sm text-zinc-500">
            {filtro === "aberta" ? "Nenhuma demanda aberta. Elas aparecem aqui quando você avisa um gestor pelo Acompanhamento ou pela aba Ofertas." : "Nada por aqui."}
          </Card>
        ) : null}

        {grupos.map(([g, ds]) => (
          <Card key={g} className="overflow-hidden">
            <div className="flex items-center gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-white/10">
              <span className="font-semibold">👤 {g}</span>
              <span className="rounded-md bg-zinc-100 px-1.5 text-xs font-semibold dark:bg-white/10">{ds.length}</span>
            </div>
            <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {ds.map((d) => {
                const t = TIPO[d.tipo] ?? { label: d.tipo, cor: "bg-zinc-500/15" };
                const ok = d.status === "concluida";
                return (
                  <li key={d.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <a href={adsManagerUrl(d.ad_account_id)} target="_blank" rel="noopener noreferrer" className="font-semibold hover:text-blue-600 hover:underline">
                          {d.client_name ?? d.ad_account_id}
                        </a>
                        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${t.cor}`}>{t.label}</span>
                        {ok ? (
                          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            ✓ Concluída{d.concluido_por === "manual" ? " (manual)" : " pela API"}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{d.titulo}</div>
                      {d.resultado ? <div className={`mt-0.5 text-xs font-medium ${ok ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>{d.resultado}</div> : null}
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        pedido {ago(d.created_at)}
                        {d.conferido_em ? ` · conferido ${ago(d.conferido_em)}` : " · ainda não conferido"}
                        {d.concluido_em ? ` · concluído ${ago(d.concluido_em)}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {d.status === "aberta" ? (
                        <>
                          <Btn small onClick={() => void conferir([d.id])} disabled={!!conferindo}>
                            {conferindo === d.id ? "Conferindo…" : "🔄 Conferir"}
                          </Btn>
                          <Btn small onClick={() => void acao(d.id, "concluir")} title="Marca como feita sem a API conferir">
                            ✓ Concluir
                          </Btn>
                          <button onClick={() => void acao(d.id, "cancelar")} className="px-1 text-xs text-zinc-500 hover:text-red-600 hover:underline">
                            cancelar
                          </button>
                        </>
                      ) : (
                        <button onClick={() => void acao(d.id, "reabrir")} className="px-1 text-xs text-zinc-500 hover:underline">
                          reabrir
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
