"use client";

import { useEffect, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { api, campo, Campo, Erro, quando } from "@/components/hype/meta/base";
import type { Ficha } from "@/components/hype/meta/conta";
import type { Perfil } from "@/lib/hype/meta-relatorio";

interface Retrato {
  id: string;
  seguidores: number | null;
  posts: number | null;
  periodo_dias: number;
  alcance: number | null;
  visitas_perfil: number | null;
  contas_engajadas: number | null;
  interacoes: number | null;
  nota: string;
  created_at: string;
}
const n = (v: number | null) => (v == null ? "—" : v.toLocaleString("pt-BR"));

export function Instagram({ ficha, onMudou }: { ficha: Ficha; onMudou: () => void }) {
  const ig = ficha.extra.ig_id;
  const [perfis, setPerfis] = useState<Perfil[] | null>(null);
  const [retratos, setRetratos] = useState<Retrato[] | null>(null);
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    api<{ itens: Perfil[] }>("/api/hype/meta/opcoes?tipo=perfis").then((d) => setPerfis(d.itens)).catch((e: Error) => setErro(e.message));
  }, []);
  useEffect(() => {
    if (!ig) return;
    let vivo = true;
    api<{ retratos: Retrato[] }>(`/api/hype/meta/instagram?ig=${ig}`).then((d) => vivo && setRetratos(d.retratos)).catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [ig, versao]);

  async function escolher(id: string) {
    const p = perfis?.find((x) => x.ig_id === id);
    setErro("");
    setRetratos(null);
    try {
      await api("/api/hype/meta/conta", { conta: ficha.conta_id, ig_id: id, ig_usuario: p?.usuario ?? "" }, "PUT");
      onMudou();
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  async function tirar() {
    setRodando(true);
    setErro("");
    try {
      await api("/api/hype/meta/instagram", { ig, nota });
      setNota("");
      setVersao((v) => v + 1);
    } catch (e) {
      setErro((e as Error).message);
    }
    setRodando(false);
  }
  const primeiro = retratos?.[retratos.length - 1]?.seguidores ?? 0;
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Campo label="Instagram deste cliente">
          <select value={ig} onChange={(e) => void escolher(e.target.value)} className={`${campo} w-64`}>
            <option value="">{perfis ? "Escolha…" : "Carregando…"}</option>
            {ig && !perfis?.some((p) => p.ig_id === ig) ? <option value={ig}>@{ficha.extra.ig_usuario}</option> : null}
            {perfis?.map((p) => <option key={p.ig_id} value={p.ig_id}>@{p.usuario}</option>)}
          </select>
        </Campo>
        {ig ? (
          <>
            <Campo label="Anotação (opcional)"><input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="antes do tráfego" className={`${campo} w-56`} /></Campo>
            <Btn primary onClick={() => void tirar()} disabled={rodando}>{rodando ? "Lendo…" : "Tirar retrato agora"}</Btn>
          </>
        ) : null}
      </div>
      <Erro>{erro}</Erro>
      {ig ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] tracking-wide text-zinc-500 uppercase">
              <tr className="border-b border-zinc-200 dark:border-white/10">
                {["Data", "Seguidores", "Desde o 1º", "Alcance", "Visitas ao perfil", "Contas engajadas", "Interações", "Anotação"].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {retratos?.map((r) => {
                const dif = (r.seguidores ?? 0) - primeiro;
                return (
                  <tr key={r.id} className="border-b border-zinc-100 tabular-nums last:border-0 dark:border-white/5">
                    <td className="px-3 py-2 whitespace-nowrap">{quando(r.created_at)}</td>
                    <td className="px-3 py-2 font-semibold">{n(r.seguidores)}</td>
                    <td className="px-3 py-2">{r.seguidores == null ? "—" : `${dif > 0 ? "+" : ""}${n(dif)}`}</td>
                    <td className="px-3 py-2">{n(r.alcance)} <span className="text-[11px] text-zinc-500">({r.periodo_dias}d)</span></td>
                    <td className="px-3 py-2">{n(r.visitas_perfil)}</td>
                    <td className="px-3 py-2">{n(r.contas_engajadas)}</td>
                    <td className="px-3 py-2">{n(r.interacoes)}</td>
                    <td className="px-3 py-2">{r.nota}</td>
                  </tr>
                );
              })}
              {!retratos?.length ? <tr><td colSpan={8} className="px-3 py-6 text-center text-zinc-500">{retratos ? "Nenhum retrato ainda. Tire um antes de ligar o tráfego: a Meta só informa os seguidores do momento." : "Carregando…"}</td></tr> : null}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}
