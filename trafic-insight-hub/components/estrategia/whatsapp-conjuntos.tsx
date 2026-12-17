"use client";

import { useEffect, useMemo, useState } from "react";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { loadClientes, type Cliente } from "./use-carteira";
import { Btn, Card } from "./ui";

// Dez/2026: Configurações → Automações → "WhatsApp dos conjuntos": escolhe uma conta e puxa da Meta o WhatsApp de cada
// conjunto ativo (inclui em revisão e programados), comparando com o(s) número(s) da ficha.

type Situacao = "igual" | "diferente" | "sem_numero" | "sem_ficha" | "vaga";
interface Conjunto {
  id: string;
  nome: string;
  campanha: string;
  numero: string | null;
  destino: string | null;
  programado: boolean;
  situacao: Situacao;
}
interface Resposta {
  conta: string;
  ficha: string[];
  conjuntos: Conjunto[];
  error?: string;
}

const SIT: Record<Situacao, { label: string; cls: string }> = {
  diferente: { label: "✗ Diferente da ficha", cls: "bg-red-500/15 text-red-700 dark:text-red-300" },
  sem_numero: { label: "Sem número no conjunto", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  sem_ficha: { label: "Ficha sem WhatsApp", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  vaga: { label: "VAGA (não confere)", cls: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300" },
  igual: { label: "✓ Igual à ficha", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
};

const fmtNum = (s: string) => {
  const d = s.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  const m = d.match(/^(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : s;
};

export function WhatsappConjuntos() {
  const [contas, setContas] = useState<Cliente[]>([]);
  const [conta, setConta] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Resposta | null>(null);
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

  const resumo = useMemo(() => {
    const m = new Map<Situacao, number>();
    for (const c of res?.conjuntos ?? []) m.set(c.situacao, (m.get(c.situacao) ?? 0) + 1);
    return m;
  }, [res]);
  const numeros = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of res?.conjuntos ?? []) if (c.numero) m.set(fmtNum(c.numero), (m.get(fmtNum(c.numero)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [res]);

  async function puxar() {
    if (!conta) return;
    setBusy(true);
    setErro(null);
    setRes(null);
    try {
      const txt = await fetch("/api/estrategia/whatsapp-conjuntos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: conta }) }).then((r) => r.text());
      let d: Resposta;
      try {
        d = JSON.parse(txt);
      } catch {
        throw new Error("A Meta demorou demais. Tente de novo.");
      }
      if (d.error) throw new Error(d.error);
      setRes(d);
    } catch (e) {
      setErro((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <Card className="p-4">
      <div className="text-sm font-semibold">💬 WhatsApp dos conjuntos</div>
      <div className="mb-3 text-xs text-zinc-500">Puxa da Meta o WhatsApp de todos os conjuntos ativos de uma conta (inclui em revisão e programados) e compara com a ficha.</div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={conta}
          onChange={(e) => setConta(e.target.value)}
          aria-label="Conta"
          className="h-9 min-w-[16rem] rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
        >
          <option value="">Escolha a conta…</option>
          {contas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Btn primary onClick={() => void puxar()} disabled={!conta || busy}>
          {busy ? "Puxando…" : "Puxar WhatsApp"}
        </Btn>
      </div>

      {erro ? <div className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}

      {res ? (
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span>
              <span className="text-zinc-500">Ficha:</span> <b>{res.ficha.length ? res.ficha.map(fmtNum).join(" / ") : "sem WhatsApp"}</b>
            </span>
            <span className="text-zinc-500">{res.conjuntos.length} conjunto(s) ativo(s)</span>
            {(["diferente", "sem_numero", "sem_ficha", "igual"] as Situacao[]).map((s) =>
              resumo.get(s) ? (
                <span key={s} className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${SIT[s].cls}`}>
                  {SIT[s].label}: {resumo.get(s)}
                </span>
              ) : null,
            )}
          </div>
          {numeros.length ? (
            <div className="text-xs text-zinc-500">
              Números em uso: {numeros.map(([n, q]) => `${n} (${q})`).join(" · ")}
            </div>
          ) : null}
          {res.conjuntos.length ? (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-white/10">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs tracking-wide text-zinc-500 uppercase">
                    <th className="px-3 py-2">Conjunto</th>
                    <th className="px-3 py-2">WhatsApp</th>
                    <th className="px-3 py-2">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {res.conjuntos.map((c) => (
                    <tr key={c.id} className="border-t border-zinc-100 dark:border-white/[0.06]">
                      <td className="px-3 py-2">
                        <a href={adsManagerUrl(conta)} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-blue-600 hover:underline">
                          {c.nome}
                        </a>
                        <div className="text-xs text-zinc-500">
                          {c.campanha}
                          {c.programado ? " · programado" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-semibold whitespace-nowrap tabular-nums">{c.numero ? fmtNum(c.numero) : "—"}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap ${SIT[c.situacao].cls}`}>{SIT[c.situacao].label}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-sm text-zinc-500">Nenhum conjunto ativo nessa conta.</div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
