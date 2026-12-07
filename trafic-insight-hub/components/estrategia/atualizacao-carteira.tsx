"use client";

import { useState } from "react";
import { loadClientes, type Cliente } from "@/components/estrategia/use-carteira";
import { Btn, Card } from "@/components/estrategia/ui";

type Aviso = { ok: boolean; texto: string };

export function AtualizacaoCarteira() {
  const [historico, setHistorico] = useState<{ feito: number; total: number } | null>(null);
  const [recalculando, setRecalculando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  async function buscarHistorico() {
    setAviso(null);
    let contas: Cliente[];
    try {
      contas = (await loadClientes()).filter((c) => c.selected && c.active && !c.archived);
    } catch (e) {
      setAviso({ ok: false, texto: (e as Error).message });
      return;
    }
    if (!contas.length) {
      setAviso({ ok: false, texto: "Não há contas ativas marcadas em Contas exibidas." });
      return;
    }

    setHistorico({ feito: 0, total: contas.length });
    const falhas: string[] = [];
    let concluidas = 0;
    for (let i = 0; i < contas.length; i++) {
      const c = contas[i];
      try {
        const r = await fetch("/api/meta/resync-days", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountIds: [c.id], days: 40 }),
        });
        const d = (await r.json()) as { error?: string; out?: Array<{ error?: string }> };
        if (!r.ok || d.error || d.out?.[0]?.error) throw new Error(d.error ?? d.out?.[0]?.error ?? "Falha ao buscar histórico.");
        concluidas++;
      } catch (e) {
        falhas.push(`${c.name}: ${(e as Error).message}`);
      }
      setHistorico({ feito: i + 1, total: contas.length });
    }
    setHistorico(null);
    setAviso({
      ok: falhas.length === 0,
      texto: `${concluidas} de ${contas.length} contas atualizadas com até 40 dias.${falhas.length ? ` Falhas: ${falhas.join(" · ")}` : ""}`,
    });
  }

  async function recalcularPrioridades() {
    setRecalculando(true);
    setAviso(null);
    try {
      const r = await fetch("/api/alerts/bulk-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notify: false }),
      });
      const d = (await r.json()) as {
        error?: string;
        results?: Array<{ outcome: string }>;
        asana?: { configured: boolean; updated: string[]; unchanged: number; notFound: string[]; ambiguous: string[]; errors: string[] };
      };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível recalcular as prioridades.");
      const alteradas = d.results?.filter((x) => x.outcome === "updated").length ?? 0;
      const semDados = d.results?.filter((x) => x.outcome === "skipped").length ?? 0;
      const asana = d.asana;
      let texto = `Recalculado: ${alteradas} prioridade(s) alterada(s), ${semDados} conta(s) sem dados suficientes ou sem meta.`;
      if (!asana) texto += " Nenhuma prioridade calculável foi sincronizada com o Asana nessa rodada.";
      else if (!asana.configured) texto += " Asana não está configurado.";
      else if (asana.errors.length || asana.notFound.length || asana.ambiguous.length) {
        texto += ` Asana: ${asana.updated.length} atualizada(s), ${asana.notFound.length} sem correspondência, ${asana.ambiguous.length} com correspondência ambígua${asana.errors.length ? `; erro: ${asana.errors.join("; ")}` : ""}.`;
      } else texto += ` Asana atualizado: ${asana.updated.length} tarefa(s); ${asana.unchanged} já estavam corretas.`;
      setAviso({ ok: !asana?.errors.length && !asana?.notFound.length && !asana?.ambiguous.length, texto });
    } catch (e) {
      setAviso({ ok: false, texto: (e as Error).message });
    } finally {
      setRecalculando(false);
    }
  }

  const busy = !!historico || recalculando;

  return (
    <div className="flex flex-col gap-4 p-4 lg:p-6">
      <Card className="p-4">
        <h2 className="font-semibold">Atualizar histórico</h2>
        <p className="mt-1 text-sm text-zinc-500">Busca novamente na Meta os últimos 40 dias das contas ativas marcadas em “Contas exibidas”. Se alguma conta falhar, o resultado mostra qual precisa de nova tentativa.</p>
        <div className="mt-3"><Btn onClick={() => void buscarHistorico()} disabled={busy}>
          {historico ? `Buscando histórico ${historico.feito}/${historico.total}…` : "Buscar histórico · 40 dias"}
        </Btn></div>
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold">Recalcular prioridades</h2>
        <p className="mt-1 text-sm text-zinc-500">Reavalia as prioridades das contas da carteira usando os últimos 3 dias fechados e atualiza o Asana. Não envia aviso pelo WhatsApp.</p>
        <div className="mt-3"><Btn onClick={() => void recalcularPrioridades()} disabled={busy}>
          {recalculando ? "Recalculando e atualizando Asana…" : "Recalcular todas as prioridades"}
        </Btn></div>
      </Card>

      {aviso ? <div role="status" className={`rounded-lg px-3 py-2 text-sm ${aviso.ok ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" : "bg-amber-500/10 text-amber-800 dark:text-amber-200"}`}>{aviso.texto}</div> : null}
    </div>
  );
}
