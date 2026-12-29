"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Btn } from "@/components/estrategia/ui";

// Etapa 379: peças comuns das telas da conta (HYPE → Tráfego → cliente).

export const campo = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900 dark:text-zinc-100 dark:border-white/10 dark:bg-[#14223F]";
export const area = "rounded-lg border border-zinc-300 bg-white p-2.5 text-sm text-zinc-900 dark:text-zinc-100 dark:border-white/10 dark:bg-[#14223F]";

export async function api<T>(url: string, corpo?: unknown, metodo: "POST" | "PUT" = "POST"): Promise<T> {
  const r = await fetch(url, corpo === undefined ? { cache: "no-store" } : { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const d = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!d) throw new Error("O servidor demorou demais pra responder. Se era uma alteração, confira no Gerenciador antes de repetir.");
  if (d.error) throw new Error(d.error);
  return d;
}

export function Campo({ label, dica, children, className = "" }: { label: string; dica?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-zinc-500 ${className}`}>
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      {children}
      {dica ? <span className="text-[11px]">{dica}</span> : null}
    </label>
  );
}

export function Erro({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">{children}</p> : null;
}
export function Ok({ children }: { children: ReactNode }) {
  return children ? <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{children}</p> : null;
}

export function Janela({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className="flex max-h-[90vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#0D1830]">
        <h2 className="text-sm font-semibold">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

export type Pedido = Record<string, unknown> & { acao: string; id: string; nivel: "campaign" | "adset" | "ad" };

// Toda alteração passa por aqui: primeiro mostra o que vai mudar, só executa depois do Confirmar.
export function Confirmar({ conta, pedido, onFechar, onFeito }: { conta: string; pedido: Pedido; onFechar: () => void; onFeito: (resumo: string) => void }) {
  const [previa, setPrevia] = useState<{ resumo: string; avisos: string[] } | null>(null);
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState(false);
  useEffect(() => {
    let vivo = true;
    api<{ resumo: string; avisos: string[] }>("/api/hype/meta/acao", { conta, ...pedido })
      .then((d) => vivo && setPrevia(d))
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [conta, pedido]);
  async function aplicar() {
    setRodando(true);
    setErro("");
    try {
      const d = await api<{ resumo: string }>("/api/hype/meta/acao", { conta, ...pedido, aplicar: true });
      onFeito(d.resumo);
    } catch (e) {
      setErro((e as Error).message);
      setRodando(false);
    }
  }
  return (
    <Janela titulo="Confirmar alteração" onFechar={rodando ? () => {} : onFechar}>
      {previa ? <p className="text-sm">{previa.resumo}</p> : erro ? null : <p className="text-sm text-zinc-500">Conferindo na Meta…</p>}
      {previa?.avisos.map((a) => <p key={a} className="text-xs text-amber-700 dark:text-amber-300">{a}</p>)}
      <Erro>{erro}</Erro>
      <div className="flex justify-end gap-2">
        <Btn onClick={onFechar} disabled={rodando}>Cancelar</Btn>
        <Btn primary onClick={() => void aplicar()} disabled={!previa || rodando}>{rodando ? "Aplicando…" : "Confirmar"}</Btn>
      </div>
    </Janela>
  );
}

export const moedaFmt = (moeda: string) => {
  const f = new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda || "BRL" });
  return (v: number | null | undefined) => (v == null ? "—" : f.format(v));
};
export const intFmt = (v: number) => Math.round(v).toLocaleString("pt-BR");
export const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
