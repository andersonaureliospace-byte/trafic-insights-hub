"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Btn } from "@/components/estrategia/ui";
import { HypeHeader } from "@/components/hype/shell";
import { api, Erro } from "@/components/hype/meta/base";
import { Desempenho } from "@/components/hype/meta/desempenho";
import { Auditoria } from "@/components/hype/meta/auditoria";
import { Relatorio } from "@/components/hype/meta/relatorio";
import { Instagram } from "@/components/hype/meta/instagram";
import { Criar, type Inicio } from "@/components/hype/meta/criar";
import { MetasConta } from "@/components/hype/meta/metas";

// Etapa 379: a conta do cliente por dentro (antes: sistema meta_anderson, no PC).
export interface Ficha {
  conta_id: string;
  nome: string;
  cliente: string;
  cpa_meta: number | null;
  extra: {
    resultado: string;
    toleravel: number | null;
    gasto_minimo: number | null;
    limite_custo: number;
    ig_id: string;
    ig_usuario: string;
    destino_relatorio: string;
    destino_nome: string;
  };
}

const ABAS = { desempenho: "Desempenho", auditoria: "Auditoria", relatorio: "Relatório", instagram: "Instagram", criar: "Criar anúncio", metas: "Metas e histórico" } as const;
type Aba = keyof typeof ABAS;

export function ContaMeta({ conta, criar = false }: { conta: string; criar?: boolean }) {
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState<Aba>(criar ? "criar" : "desempenho");
  const [inicio, setInicio] = useState<Inicio & { n: number }>({ onde: "duplicar", conjunto: "", n: 0 });
  // abre a criação já no ponto certo (n novo = formulário limpo)
  const irCriar = (i: Inicio) => {
    setInicio((x) => ({ ...i, n: x.n + 1 }));
    setAba("criar");
  };
  const carregar = useCallback(
    () =>
      api<{ ficha: Ficha }>(`/api/hype/meta/conta?so=ficha&conta=${encodeURIComponent(conta)}`)
        .then((d) => setFicha(d.ficha))
        .catch((e: Error) => setErro(e.message)),
    [conta],
  );
  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title={ficha ? ficha.cliente || ficha.nome : "Conta"} sub={ficha ? `${ficha.nome} · ${ficha.conta_id}` : "carregando…"}>
        <Link href="/hype/trafego" className="text-sm text-blue-700 hover:underline dark:text-blue-300">← Todas as contas</Link>
        <a
          href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(conta)}`}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-blue-700 hover:underline dark:text-blue-300"
        >
          Gerenciador ↗
        </a>
        <Btn primary onClick={() => irCriar({ onde: "duplicar", conjunto: "" })}>+ Criar anúncio</Btn>
      </HypeHeader>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-zinc-200 px-4 lg:px-6 dark:border-white/10">
        {(Object.keys(ABAS) as Aba[]).map((a) => (
          <button
            key={a}
            role="tab"
            aria-selected={aba === a}
            onClick={() => setAba(a)}
            className={`border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap ${aba === a ? "border-blue-600 text-blue-700 dark:text-blue-300" : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"}`}
          >
            {ABAS[a]}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <Erro>{erro}</Erro>
        {ficha ? (
          aba === "desempenho" ? <Desempenho conta={ficha.conta_id} onCriar={irCriar} />
          : aba === "auditoria" ? <Auditoria conta={ficha.conta_id} />
          : aba === "relatorio" ? <Relatorio ficha={ficha} />
          : aba === "instagram" ? <Instagram ficha={ficha} onMudou={() => void carregar()} />
          : aba === "criar" ? <Criar key={inicio.n} ficha={ficha} inicio={inicio} />
          : <MetasConta ficha={ficha} onSalvo={() => void carregar()} />
        ) : null}
      </div>
    </div>
  );
}
