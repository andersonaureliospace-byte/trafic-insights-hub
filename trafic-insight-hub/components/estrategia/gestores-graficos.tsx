"use client";

import { useMemo } from "react";
import { usePriorityOptions } from "@/lib/priority-context";
import type { Cliente } from "./use-carteira";
import { Card } from "./ui";

// Dez/2026: Configurações → Gestores → quadro com 3 gráficos da carteira (contas exibidas, sem arquivadas):
//   1) contas por gestor · 2) cada gestor por prioridade (barra empilhada) · 3) total de contas por prioridade
//   4) meta de investimento mensal por gestor (soma do "investimento mensal" da ficha de cada conta).

const SEM_RESP = "Sem responsável";
const SEM_PRIO = { id: "", label: "Sem prioridade", color: "#94a3b8" };
const brl0 = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Math.round(v));
const ORDEM = ["critica", "alta", "media", "baixa", "inauguracao"]; // da mais urgente pra mais leve

function Barra({ valor, max, cor }: { valor: number; max: number; cor: string }) {
  return (
    <div className="h-5 flex-1 overflow-hidden rounded-md bg-zinc-100 dark:bg-white/[0.06]">
      <div className="h-full rounded-md" style={{ width: `${(valor / max) * 100}%`, backgroundColor: cor }} />
    </div>
  );
}

export function GestoresGraficos({ clientes }: { clientes: Cliente[] }) {
  const { options } = usePriorityOptions();
  const prios = useMemo(() => {
    const byId = new Map(options.map((o) => [o.id, o]));
    return [...ORDEM.map((id) => byId.get(id)).filter((o): o is NonNullable<typeof o> => !!o), SEM_PRIO];
  }, [options]);

  const dados = useMemo(() => {
    const porGestor = new Map<string, Map<string, number>>();
    const verba = new Map<string, { soma: number; semMeta: number }>();
    const porPrio = new Map<string, number>();
    for (const c of clientes) {
      const g = c.responsible?.trim() || SEM_RESP;
      const p = c.priority && prios.some((x) => x.id === c.priority) ? c.priority : "";
      const m = porGestor.get(g) ?? new Map<string, number>();
      m.set(p, (m.get(p) ?? 0) + 1);
      porGestor.set(g, m);
      porPrio.set(p, (porPrio.get(p) ?? 0) + 1);
      const v = verba.get(g) ?? { soma: 0, semMeta: 0 };
      if (c.monthly && c.monthly > 0) v.soma += c.monthly;
      else v.semMeta++;
      verba.set(g, v);
    }
    const verbaTotal = [...verba.values()].reduce((s, v) => s + v.soma, 0);
    const gestores = [...porGestor.entries()]
      .map(([nome, m]) => ({ nome, total: [...m.values()].reduce((s, n) => s + n, 0), m }))
      .sort((a, b) => (a.nome === SEM_RESP ? 1 : b.nome === SEM_RESP ? -1 : b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR")));
    return { gestores, porPrio, total: clientes.length, verba, verbaTotal };
  }, [clientes, prios]);

  if (!clientes.length) return null;
  const maxGestor = Math.max(1, ...dados.gestores.map((g) => g.total));
  const maxPrio = Math.max(1, ...prios.map((p) => dados.porPrio.get(p.id) ?? 0));
  const porVerba = [...dados.gestores].sort((a, b) => (a.nome === SEM_RESP ? 1 : b.nome === SEM_RESP ? -1 : (dados.verba.get(b.nome)?.soma ?? 0) - (dados.verba.get(a.nome)?.soma ?? 0)));
  const maxVerba = Math.max(1, ...porVerba.map((g) => dados.verba.get(g.nome)?.soma ?? 0));

  return (
    <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-4">
      {/* 1) contas por gestor */}
      <Card className="p-4">
        <div className="text-sm font-semibold">Contas por gestor</div>
        <div className="mb-3 text-xs text-zinc-500">{dados.total} contas na carteira</div>
        <div className="flex flex-col gap-2">
          {dados.gestores.map((g) => (
            <div key={g.nome} className="flex items-center gap-2 text-sm">
              <span className="w-28 shrink-0 truncate" title={g.nome}>{g.nome}</span>
              <Barra valor={g.total} max={maxGestor} cor={g.nome === SEM_RESP ? "#94a3b8" : "#3b82f6"} />
              <span className="w-14 shrink-0 text-right font-semibold tabular-nums">
                {g.total} <span className="text-xs font-normal text-zinc-500">{Math.round((g.total / dados.total) * 100)}%</span>
              </span>
            </div>
          ))}
        </div>
      </Card>

      {/* 2) cada gestor por prioridade (empilhado) */}
      <Card className="p-4">
        <div className="text-sm font-semibold">Gestor por prioridade</div>
        <div className="mb-3 text-xs text-zinc-500">Quanto da carteira de cada um é urgente</div>
        <div className="flex flex-col gap-2">
          {dados.gestores.map((g) => (
            <div key={g.nome} className="flex items-center gap-2 text-sm">
              <span className="w-28 shrink-0 truncate" title={g.nome}>{g.nome}</span>
              <div className="flex h-5 flex-1 overflow-hidden rounded-md bg-zinc-100 dark:bg-white/[0.06]">
                {prios.map((p) => {
                  const n = g.m.get(p.id) ?? 0;
                  if (!n) return null;
                  return (
                    <div
                      key={p.id || "sem"}
                      title={`${g.nome} · ${p.label}: ${n}`}
                      className="flex h-full items-center justify-center text-[11px] font-bold text-white"
                      style={{ width: `${(n / g.total) * 100}%`, backgroundColor: p.color }}
                    >
                      {n / g.total >= 0.12 ? n : ""}
                    </div>
                  );
                })}
              </div>
              <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{g.total}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500">
          {prios.filter((p) => (dados.porPrio.get(p.id) ?? 0) > 0).map((p) => (
            <span key={p.id || "sem"} className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: p.color }} />
              {p.label}
            </span>
          ))}
        </div>
      </Card>

      {/* 3) total por prioridade */}
      <Card className="p-4">
        <div className="text-sm font-semibold">Contas por prioridade</div>
        <div className="mb-3 text-xs text-zinc-500">Toda a carteira</div>
        <div className="flex flex-col gap-2">
          {prios.map((p) => {
            const n = dados.porPrio.get(p.id) ?? 0;
            if (!n && !p.id) return null;
            return (
              <div key={p.id || "sem"} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0 truncate font-medium" style={{ color: p.color }}>{p.label}</span>
                <Barra valor={n} max={maxPrio} cor={p.color} />
                <span className="w-14 shrink-0 text-right font-semibold tabular-nums">
                  {n} <span className="text-xs font-normal text-zinc-500">{Math.round((n / dados.total) * 100)}%</span>
                </span>
              </div>
            );
          })}
        </div>
      </Card>
      {/* 4) meta mensal por gestor */}
      <Card className="p-4">
        <div className="text-sm font-semibold">Meta de investimento mensal por gestor</div>
        <div className="mb-3 text-xs text-zinc-500">{brl0(dados.verbaTotal)}/mês na carteira (investimento mensal da ficha)</div>
        <div className="flex flex-col gap-2">
          {porVerba.map((g) => {
            const v = dados.verba.get(g.nome) ?? { soma: 0, semMeta: 0 };
            return (
              <div key={g.nome} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0 truncate" title={g.nome}>{g.nome}</span>
                <Barra valor={v.soma} max={maxVerba} cor={g.nome === SEM_RESP ? "#94a3b8" : "#10b981"} />
                <span className="shrink-0 whitespace-nowrap text-right font-semibold tabular-nums" title={v.semMeta ? `${v.semMeta} conta(s) sem investimento mensal na ficha` : undefined}>
                  {brl0(v.soma)}{" "}
                  <span className="text-xs font-normal text-zinc-500">{dados.verbaTotal ? Math.round((v.soma / dados.verbaTotal) * 100) : 0}%</span>
                  {v.semMeta ? <span className="ml-1 text-[11px] font-normal text-amber-600 dark:text-amber-400">+{v.semMeta} sem meta</span> : null}
                </span>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
