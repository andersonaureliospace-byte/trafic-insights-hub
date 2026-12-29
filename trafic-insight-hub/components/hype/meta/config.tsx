"use client";

import { useEffect, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { api, campo, Campo, Erro, Ok } from "@/components/hype/meta/base";
import { EscolherGrupo } from "@/components/hype/meta/grupo";

interface Cfg {
  sem_sql?: boolean;
  tem_secret: boolean;
  pente_fino_ativo: boolean;
  pente_fino_grupo: string;
  pente_fino_pessoal: boolean;
  saldo_minimo: number;
  saldo_dias: number;
  gasto_alerta: number;
}
const GRUPO_PADRAO = "120363425267700891@g.us";

// Etapa 379: chave do app da HYPE, teste do token e pente fino diário (salva separado do botão Salvar da página).
export function ConfigMeta() {
  const [c, setC] = useState<Cfg | null>(null);
  const [secret, setSecret] = useState("");
  const [grupoNome, setGrupoNome] = useState("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  useEffect(() => {
    api<Cfg>("/api/hype/meta/config").then(setC).catch((e: Error) => setErro(e.message));
  }, []);
  const set = (p: Partial<Cfg>) => setC((x) => (x ? { ...x, ...p } : x));
  async function rodar(f: () => Promise<string>) {
    setErro("");
    setOk("");
    try {
      setOk(await f());
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  const salvar = () =>
    rodar(async () => {
      const { pente_fino_ativo, pente_fino_grupo, pente_fino_pessoal, saldo_minimo, saldo_dias, gasto_alerta } = c!;
      await api("/api/hype/meta/config", { pente_fino_ativo, pente_fino_grupo, pente_fino_pessoal, saldo_minimo, saldo_dias, gasto_alerta, ...(secret ? { app_secret: secret } : {}) }, "PUT");
      if (secret) set({ tem_secret: true });
      setSecret("");
      return "Pente fino e chave salvos.";
    });
  const testar = () => rodar(async () => (await api<{ mensagem: string }>("/api/hype/meta/config", {})).mensagem);
  return (
    <Card className="flex flex-col gap-3 p-4 lg:col-span-2">
      <h2 className="text-sm font-semibold">Pente fino diário e conexão da Meta</h2>
      {c?.sem_sql ? <p className="text-sm text-amber-700 dark:text-amber-300">Rode o SQL 0070 (hype_meta_anderson) no Supabase pra liberar esta parte.</p> : c ? (
        <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.pente_fino_ativo} onChange={(e) => set({ pente_fino_ativo: e.target.checked })} /> Mandar o pente fino todo dia às 8h</label>
          <div className="grid gap-3 lg:grid-cols-2">
            <Campo label="No grupo"><EscolherGrupo valor={c.pente_fino_grupo} nome={grupoNome || (c.pente_fino_grupo === GRUPO_PADRAO ? "🤖Alertas | Tráfico Insight Hub" : "")} onMudar={(id, n) => { set({ pente_fino_grupo: id }); setGrupoNome(n); }} /></Campo>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.pente_fino_pessoal} onChange={(e) => set({ pente_fino_pessoal: e.target.checked })} /> Também no meu WhatsApp pessoal</label>
          </div>
          <div className="flex flex-wrap gap-3">
            <Campo label="Avisar saldo abaixo de (R$)"><input type="number" min={0} value={c.saldo_minimo} onChange={(e) => set({ saldo_minimo: Number(e.target.value) })} className={`${campo} w-32`} /></Campo>
            <Campo label="Ou pra menos de (dias)"><input type="number" min={0} step="0.5" value={c.saldo_dias} onChange={(e) => set({ saldo_dias: Number(e.target.value) })} className={`${campo} w-32`} /></Campo>
            <Campo label="Só avisar custo se gastou (R$)"><input type="number" min={0} value={c.gasto_alerta} onChange={(e) => set({ gasto_alerta: Number(e.target.value) })} className={`${campo} w-32`} /></Campo>
            <Campo label="Chave secreta do app (opcional)" dica="O META_APP_SECRET do .env antigo"><input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={c.tem_secret ? "preenchida" : ""} className={`${campo} w-64`} /></Campo>
          </div>
          <div className="flex flex-wrap gap-2"><Btn primary onClick={() => void salvar()}>Salvar esta parte</Btn><Btn onClick={() => void testar()}>Testar token da Meta</Btn></div>
        </>
      ) : null}
      <Erro>{erro}</Erro>
      <Ok>{ok}</Ok>
    </Card>
  );
}
