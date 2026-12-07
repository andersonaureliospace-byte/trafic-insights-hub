"use client";

import { useEffect, useState } from "react";
import { loadClientes, type Cliente } from "@/components/estrategia/use-carteira";
import { Btn, Card } from "@/components/estrategia/ui";

type Aviso = { ok: boolean; texto: string };

export function AtualizacaoCarteira() {
  const [contas, setContas] = useState<Cliente[]>([]);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [historico, setHistorico] = useState<{ feito: number; total: number } | null>(null);
  const [recalculando, setRecalculando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  useEffect(() => {
    void loadClientes().then((lista) => {
      const ativas = lista.filter((c) => c.selected && c.active && !c.archived);
      setContas(ativas);
      setSelecionadas(ativas.map((c) => c.id));
    }).catch((e) => setAviso({ ok: false, texto: (e as Error).message }));
  }, []);

  async function buscarHistorico() {
    setAviso(null);
    const alvo = contas.filter((c) => selecionadas.includes(c.id));
    if (!alvo.length) {
      setAviso({ ok: false, texto: "Não há contas ativas marcadas em Contas exibidas." });
      return;
    }

    setHistorico({ feito: 0, total: alvo.length });
    const falhas: string[] = [];
    let concluidas = 0;
    for (let i = 0; i < alvo.length; i++) {
      const c = alvo[i];
      try {
        const r = await fetch("/api/meta/resync-days", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountIds: [c.id], days: 40 }),
        });
        const body = await r.text();
        let d: { error?: string; out?: Array<{ error?: string }> };
        try { d = JSON.parse(body); } catch { throw new Error(`Servidor respondeu ${r.status}: ${body.slice(0, 160)}`); }
        if (!r.ok || d.error || d.out?.[0]?.error) throw new Error(d.error ?? d.out?.[0]?.error ?? "Falha ao buscar histórico.");
        concluidas++;
      } catch (e) {
        falhas.push(`${c.name}: ${(e as Error).message}`);
      }
      setHistorico({ feito: i + 1, total: alvo.length });
    }
    setHistorico(null);
    setAviso({
      ok: falhas.length === 0,
      texto: `${concluidas} de ${alvo.length} contas atualizadas com até 40 dias.${falhas.length ? ` Falhas: ${falhas.join(" · ")}` : ""}`,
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
        results?: Array<{ outcome: string; clientName?: string; accountId?: string; reason?: string }>;
        asana?: { configured: boolean; updated: string[]; unchanged: number; notFound: string[]; ambiguous: string[]; errors: string[] };
      };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível recalcular as prioridades.");
      const alteradas = d.results?.filter((x) => x.outcome === "updated").length ?? 0;
      const puladas = d.results?.filter((x) => x.outcome === "skipped") ?? [];
      const asana = d.asana;
      let texto = `Recalculado: ${alteradas} prioridade(s) alterada(s), ${puladas.length} conta(s) não recalculada(s).`;
      if (puladas.length) texto += ` Contas: ${puladas.map((x) => `${x.clientName ?? x.accountId ?? "Conta"} (${x.reason ?? "sem dados suficientes"})`).join("; ")}.`;
      if (!asana) texto += " Nenhuma prioridade calculável foi sincronizada com o Asana nessa rodada.";
      else if (!asana.configured) texto += " Asana não está configurado.";
      else if (asana.errors.length || asana.notFound.length || asana.ambiguous.length) {
        texto += ` Asana: ${asana.updated.length} atualizada(s), ${asana.notFound.length} sem correspondência, ${asana.ambiguous.length} com correspondência ambígua${asana.errors.length ? `; erro: ${asana.errors.join("; ")}` : ""}.`;
      } else texto += ` Asana atualizado: ${asana.updated.length} tarefa(s); ${asana.unchanged} já estavam corretas.`;
      setAviso({ ok: !puladas.length && !asana?.errors.length && !asana?.notFound.length && !asana?.ambiguous.length, texto });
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
        <p className="mt-1 text-sm text-zinc-500">Selecione as contas para buscar novamente na Meta os últimos 40 dias. A busca é feita uma conta por vez para reduzir falhas por volume.</p>
        <div className="my-3 flex gap-3 text-sm"><button className="text-blue-600 hover:underline" onClick={() => setSelecionadas(contas.map((c) => c.id))}>Selecionar todas</button><button className="text-blue-600 hover:underline" onClick={() => setSelecionadas([])}>Limpar seleção</button><span>{selecionadas.length} selecionada(s)</span></div>
        <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">{contas.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selecionadas.includes(c.id)} onChange={(e) => setSelecionadas((s) => e.target.checked ? [...s, c.id] : s.filter((id) => id !== c.id))} />{c.name}</label>)}</div>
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
