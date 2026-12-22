"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { ResumoCarteira } from "@/components/estrategia/resumo-carteira";
import { matchesResp, useCarteira } from "@/components/estrategia/use-carteira";
import { Btn, hhmm } from "@/components/estrategia/ui";

// Dez/2026: Início — a tela que abre pro estrategista. Usa a mesma carteira guardada do Acompanhamento (atualizar uma
// atualiza a outra) e o mesmo ritmo de atualização: a cada 30 min das 07h às 20h; fora disso, só quando passa de 1 hora.
const AUTO_REFRESH_MS = 30 * 60_000;
const VELHO_MS = 60 * 60_000;

export function InicioPage() {
  const { ui } = useEstr();
  const { linhas, loading, error, at, reload, refreshFicha } = useCarteira();
  const visiveis = useMemo(() => (linhas ?? []).filter((l) => matchesResp(ui.resp, l.responsible)), [linhas, ui.resp]);

  const [agora, setAgora] = useState(() => Date.now());
  const ultimaTentativa = useRef(0); // se a Meta falhar, não fica tentando a cada minuto
  useEffect(() => {
    const check = () => {
      setAgora(Date.now());
      if (at == null || loading || document.visibilityState !== "visible") return; // sem nada guardado, a própria carteira já busca
      if (Date.now() - ultimaTentativa.current < 10 * 60_000) return;
      const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date())) % 24;
      const outroDia = new Date(at).toDateString() !== new Date().toDateString();
      if (outroDia || Date.now() - at >= (h >= 7 && h < 20 ? AUTO_REFRESH_MS : VELHO_MS)) {
        ultimaTentativa.current = Date.now();
        void reload();
      }
    };
    check();
    const t = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
    };
  }, [at, loading, reload]);

  const outroDia = at != null && new Date(at).toDateString() !== new Date(agora).toDateString();
  const velho = at != null && (outroDia || agora - at >= VELHO_MS);
  const quando = at == null ? "" : outroDia ? `em ${new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hhmm(at)}` : `às ${hhmm(at)}`;
  const semNumeros = visiveis.filter((l) => !l.nums).length;

  return (
    <div className="flex flex-col">
      <PageHeader title="Resumo da carteira" sub={at != null ? `${visiveis.length} contas, atualizado ${quando}` : undefined}>
        <Btn primary onClick={() => void reload(true)} disabled={loading}>
          {loading ? "Atualizando…" : "Atualizar"}
        </Btn>
      </PageHeader>
      <div className="flex flex-col gap-3 px-4 pb-10 lg:px-6">
        {velho && !loading ? (
          <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
            <b>Números desatualizados.</b> A última atualização foi {quando}: o que aparece como “hoje” é desse horário.
          </div>
        ) : null}
        {error ? <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">Erro ao carregar: {error}</div> : null}
        {linhas != null && semNumeros > 0 ? (
          <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
            {semNumeros === 1 ? "1 conta está sem números" : `${semNumeros} contas estão sem números`} (a Meta não respondeu ou a conta é nova) e fica fora de CPA e Investimento.
          </div>
        ) : null}
        {linhas == null ? (
          error ? null : (
            <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">Carregando as contas…</div>
          )
        ) : visiveis.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">Nenhuma conta pra esse responsável.</div>
        ) : (
          <ResumoCarteira linhas={visiveis} dataAt={at} onSalvo={() => void refreshFicha()} />
        )}
      </div>
    </div>
  );
}
