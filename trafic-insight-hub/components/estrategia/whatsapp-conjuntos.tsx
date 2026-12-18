"use client";

import { useEffect, useMemo, useState } from "react";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { loadClientes, type Cliente } from "./use-carteira";
import { Btn, Card } from "./ui";

// Dez/2026: Configurações → Automações → "Auditoria de WhatsApp dos conjuntos". Escolhe uma ou várias contas e o Hub
// puxa da Meta o WhatsApp conectado em cada conjunto ativo (inclui em revisão e programados), agrupado por número:
// "Todos os conjuntos com o WhatsApp X" ou "Esses conjuntos com o X · esses com o Y". Marca se o número bate com a ficha.

type Situacao = "igual" | "diferente" | "sem_numero" | "sem_ficha" | "vaga";
interface Conjunto {
  id: string;
  nome: string;
  campanha: string;
  numero: string | null;
  programado: boolean;
  origem?: "conjunto" | "anuncio" | "pagina" | null;
  raiox?: unknown; // o que a Meta devolveu do conjunto/anúncio quando não achou número (pra descobrir onde ele está)
  situacao: Situacao;
}
interface Resultado {
  id: string;
  conta: string;
  ficha: string[];
  conjuntos: Conjunto[];
  erro?: string;
}

const fmtNum = (s: string) => {
  const d = s.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  const m = d.match(/^(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : s;
};

function Grupos({ r }: { r: Resultado }) {
  // agrupa por número (VAGA fica num grupo à parte)
  const grupos = useMemo(() => {
    const m = new Map<string, { numero: string | null; vaga: boolean; situacao: Situacao; itens: Conjunto[] }>();
    for (const c of r.conjuntos) {
      const k = c.situacao === "vaga" ? `vaga|${c.numero ?? ""}` : c.numero ?? "—";
      const g = m.get(k) ?? { numero: c.numero, vaga: c.situacao === "vaga", situacao: c.situacao, itens: [] };
      g.itens.push(c);
      m.set(k, g);
    }
    const ordem: Situacao[] = ["diferente", "sem_numero", "sem_ficha", "igual", "vaga"];
    return [...m.values()].sort((a, b) => ordem.indexOf(a.situacao) - ordem.indexOf(b.situacao) || b.itens.length - a.itens.length);
  }, [r]);

  if (r.erro) return <div className="text-sm text-red-600 dark:text-red-400">Não deu pra auditar: {r.erro}</div>;
  if (!r.conjuntos.length) return <div className="text-sm text-zinc-500">Nenhum conjunto ativo.</div>;

  const so = grupos.length === 1 ? grupos[0] : null;
  const selo = (s: Situacao) =>
    s === "igual" ? (
      <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">✓ igual à ficha</span>
    ) : s === "diferente" ? (
      <span className="rounded-md bg-red-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">✗ diferente da ficha</span>
    ) : s === "sem_ficha" ? (
      <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">ficha sem WhatsApp</span>
    ) : s === "vaga" ? (
      <span className="rounded-md bg-zinc-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">VAGA (não confere)</span>
    ) : null;
  const titulo = (g: (typeof grupos)[number], todos: boolean) => (
    <>
      {todos ? `Todos os ${g.itens.length} conjuntos` : `${g.itens.length} conjunto${g.itens.length === 1 ? "" : "s"}`}{" "}
      {g.numero ? (
        <>
          com o WhatsApp <b className="tabular-nums">{fmtNum(g.numero)}</b>
        </>
      ) : (
        <b className="text-amber-700 dark:text-amber-300">sem WhatsApp (nem no conjunto, nem na Página)</b>
      )}{" "}
      {selo(g.situacao)}
    </>
  );

  if (so && so.situacao === "igual") return <div className="text-sm">{titulo(so, true)}</div>;
  return (
    <div className="flex flex-col gap-2">
      {grupos.map((g, i) => (
        <details key={i} open={g.situacao !== "igual" && g.situacao !== "vaga"} className="rounded-lg border border-zinc-200 px-3 py-2 dark:border-white/10">
          <summary className="cursor-pointer text-sm">{titulo(g, !!so)}</summary>
          <ul className="mt-1.5 flex flex-col gap-0.5 text-xs">
            {g.itens.map((c) => (
              <li key={c.id}>
                <span className="font-medium">{c.nome}</span>
                <span className="text-zinc-500">
                  {" "}
                  · {c.campanha}
                  {c.programado ? " · programado" : ""}
                  {c.origem === "anuncio" ? " · número escolhido no anúncio" : c.origem === "pagina" ? " · padrão: WhatsApp principal da Página" : ""}
                </span>
                {c.raiox ? (
                  <details className="mt-0.5">
                    <summary className="cursor-pointer text-[11px] text-blue-600 dark:text-blue-400">🔍 raio-x (o que a Meta devolveu)</summary>
                    <pre className="mt-1 max-h-60 overflow-auto rounded bg-zinc-100 p-2 text-[10px] leading-tight dark:bg-white/[0.05]">{JSON.stringify(c.raiox, null, 1)}</pre>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

export function WhatsappConjuntos() {
  const [contas, setContas] = useState<Cliente[]>([]);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [rodando, setRodando] = useState<{ feitas: number; total: number } | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    loadClientes()
      .then((l) => vivo && setContas(l.filter((c) => c.selected && c.active && !c.archived).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))))
      .catch((e) => vivo && setErro((e as Error).message));
    return () => {
      vivo = false;
    };
  }, []);

  const visiveis = contas.filter((c) => !busca.trim() || `${c.name} ${c.responsible ?? ""}`.toLowerCase().includes(busca.trim().toLowerCase()));
  const marcar = (id: string) =>
    setMarcadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function auditar() {
    const alvo = contas.filter((c) => marcadas.has(c.id));
    if (!alvo.length) return;
    setErro(null);
    setResultados([]);
    const out: Resultado[] = [];
    for (let i = 0; i < alvo.length; i++) {
      setRodando({ feitas: i, total: alvo.length });
      const c = alvo[i];
      try {
        const txt = await fetch("/api/estrategia/whatsapp-conjuntos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: c.id }) }).then((r) => r.text());
        let d: { conta?: string; ficha?: string[]; conjuntos?: Conjunto[]; error?: string };
        try {
          d = JSON.parse(txt);
        } catch {
          d = { error: "a Meta demorou demais" };
        }
        out.push(d.error ? { id: c.id, conta: c.name, ficha: [], conjuntos: [], erro: d.error } : { id: c.id, conta: c.name, ficha: d.ficha ?? [], conjuntos: d.conjuntos ?? [] });
      } catch (e) {
        out.push({ id: c.id, conta: c.name, ficha: [], conjuntos: [], erro: (e as Error).message });
      }
      setResultados([...out]);
    }
    setRodando(null);
  }

  const problema = (r: Resultado) => !!r.erro || r.conjuntos.some((c) => c.situacao === "diferente" || c.situacao === "sem_numero" || c.situacao === "sem_ficha");
  const ordenados = [...resultados].sort((a, b) => Number(problema(b)) - Number(problema(a)) || a.conta.localeCompare(b.conta, "pt-BR"));

  return (
    <Card className="p-4">
      <div className="text-sm font-semibold">💬 Auditoria de WhatsApp dos conjuntos</div>
      <div className="mb-3 text-xs text-zinc-500">
        Marque uma ou várias contas: o Hub mostra qual WhatsApp está conectado em cada conjunto ativo (inclui em revisão e programados), agrupado por número, e se bate com a ficha.
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar conta ou gestor…"
          aria-label="Buscar conta"
          className="h-9 min-w-[14rem] rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
        />
        <Btn small onClick={() => setMarcadas(new Set([...marcadas, ...visiveis.map((c) => c.id)]))}>Marcar {busca ? "as da busca" : "todas"}</Btn>
        <Btn small onClick={() => setMarcadas(new Set())} disabled={!marcadas.size}>
          Limpar
        </Btn>
        <div className="ml-auto">
          <Btn primary onClick={() => void auditar()} disabled={!marcadas.size || !!rodando}>
            {rodando ? `Auditando ${rodando.feitas + 1} de ${rodando.total}…` : `Auditar WhatsApp (${marcadas.size})`}
          </Btn>
        </div>
      </div>

      <div className="mt-2 grid max-h-48 grid-cols-1 gap-x-4 overflow-y-auto rounded-lg border border-zinc-200 p-2 sm:grid-cols-2 lg:grid-cols-3 dark:border-white/10">
        {visiveis.map((c) => (
          <label key={c.id} className="flex cursor-pointer items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" checked={marcadas.has(c.id)} onChange={() => marcar(c.id)} className="h-4 w-4 accent-blue-600" />
            <span className="truncate">{c.name}</span>
            {c.responsible ? <span className="shrink-0 text-xs text-zinc-500">{c.responsible}</span> : null}
          </label>
        ))}
      </div>

      {erro ? <div className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}

      {ordenados.length ? (
        <div className="mt-4 flex flex-col gap-3">
          {ordenados.map((r) => (
            <div key={r.id} className={`rounded-xl border p-3 ${problema(r) ? "border-red-500/40" : "border-zinc-200 dark:border-white/10"}`}>
              <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href={adsManagerUrl(r.id)} target="_blank" rel="noopener noreferrer" className="font-semibold hover:text-blue-600 hover:underline">
                  {r.conta}
                </a>
                <span className="text-xs text-zinc-500">Ficha: {r.ficha.length ? r.ficha.map(fmtNum).join(" / ") : "sem WhatsApp"}</span>
              </div>
              <Grupos r={r} />
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
