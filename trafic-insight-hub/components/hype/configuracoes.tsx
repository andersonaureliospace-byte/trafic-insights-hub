"use client";

import { useEffect, useState, type ReactNode } from "react";
import { HypeHeader } from "@/components/hype/shell";
import { Btn, Card } from "@/components/estrategia/ui";
import { ConfigMeta } from "@/components/hype/meta/config";
import { WORKER_CODE } from "@/lib/hype/worker-code";

// Etapa 371: Configurações da HYPE — WhatsApp da prospecção (Uazapi), limite e pausa dos envios,
// mensagens (abordagem e follow-ups), IA de dúvidas e link da página de oferta.

interface Cfg {
  oferta_url: string;
  mensagem_abordagem: string;
  uazapi_url: string;
  uazapi_token: string;
  meu_whatsapp: string;
  limite_diario: number;
  pausado: boolean;
  followup_1: string;
  followup_2: string;
  ia_ativa: boolean;
  ia_base: string;
  infinitepay_handle: string;
  ativacao_valor: number;
  cobranca_dias_antes: number;
  cobranca_msg: string;
  cf_account_id: string;
  cf_api_token: string;
  cf_kv_id: string;
  cf_worker: string;
  whatsapp_hype: string;
  meta_token: string;
}

const input = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";
const area = "rounded-lg border border-zinc-300 bg-white p-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";

function Campo({ label, dica, children }: { label: string; dica?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      {children}
      {dica ? <span className="text-[11px]">{dica}</span> : null}
    </label>
  );
}

export function Configuracoes() {
  const [c, setC] = useState<Cfg | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    void fetch("/api/hype/config", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (d.error ? setMsg({ ok: false, t: d.error }) : setC(d as Cfg)));
  }, []);

  const set = (patch: Partial<Cfg>) => setC((cur) => (cur ? { ...cur, ...patch } : cur));

  async function salvar() {
    if (!c) return;
    setSalvando(true);
    setMsg(null);
    const d = await fetch("/api/hype/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) }).then((r) => r.json());
    setSalvando(false);
    setMsg(d.error ? { ok: false, t: d.error } : { ok: true, t: "Configurações salvas." });
  }

  // Etapa 379: salva só o token (sem depender do botão Salvar lá do topo) e já testa com a Meta.
  const [token, setToken] = useState<{ ok: boolean; t: string } | null>(null);
  async function salvarToken() {
    if (!c) return;
    setToken({ ok: true, t: "Salvando…" });
    try {
      const pedir = async (url: string, method: string, body: object) => {
        const d = (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json())) as { error?: string; ok?: boolean; mensagem?: string };
        if (d.error) throw new Error(d.error);
        return d;
      };
      await pedir("/api/hype/config", "PUT", { meta_token: c.meta_token.trim() });
      if (!c.meta_token.trim()) return setToken({ ok: true, t: "Token removido." });
      setToken({ ok: true, t: "Salvo. Testando com a Meta…" });
      const d = await pedir("/api/hype/meta/config", "POST", {});
      setToken({ ok: !!d.ok, t: `Salvo. ${d.mensagem ?? ""}` });
    } catch (e) {
      setToken({ ok: false, t: (e as Error).message });
    }
  }

  async function whatsapp(acao: "testar" | "webhook") {
    setMsg(null);
    const d = await fetch("/api/hype/whatsapp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao }) }).then((r) => r.json());
    setMsg(d.error ? { ok: false, t: d.error } : { ok: !!d.ok, t: d.mensagem });
  }

  if (!c) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <HypeHeader title="Configurações" />
        <p className="p-6 text-sm text-zinc-500">{msg?.t ?? "Carregando…"}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title="Configurações" sub="WhatsApp da prospecção, mensagens, IA e página de oferta">
        {msg ? <span className={`text-xs ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.t}</span> : null}
        <Btn primary onClick={() => void salvar()} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</Btn>
      </HypeHeader>

      <div className="grid gap-4 p-4 lg:grid-cols-2 lg:p-6">
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="text-sm font-semibold">WhatsApp da prospecção (Uazapi)</h2>
          <Campo label="Endereço da instância" dica="O mesmo endereço da sua conta Uazapi (ex.: https://suaconta.uazapi.com).">
            <input value={c.uazapi_url} onChange={(e) => set({ uazapi_url: e.target.value })} placeholder="https://…" className={input} />
          </Campo>
          <Campo label="Token da instância" dica="Token da instância do SEGUNDO número (o de prospecção), não o dos avisos do Hub.">
            <input value={c.uazapi_token} onChange={(e) => set({ uazapi_token: e.target.value })} type="password" autoComplete="off" className={input} />
          </Campo>
          <div className="flex flex-wrap gap-2">
            <Btn small onClick={() => void whatsapp("testar")}>Testar conexão</Btn>
            <Btn small onClick={() => void whatsapp("webhook")}>Ligar recebimento de respostas</Btn>
          </div>
          <p className="text-[11px] text-zinc-500">Salve antes de testar. &quot;Ligar recebimento&quot; configura a Uazapi pra avisar o Hub quando uma empresa responder.</p>
          <Campo label="Seu WhatsApp pessoal" dica="Pra onde vai o aviso 🙋 quando uma conversa precisar de você.">
            <input value={c.meu_whatsapp} onChange={(e) => set({ meu_whatsapp: e.target.value })} placeholder="63 99999-0000" className={input} />
          </Campo>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <h2 className="text-sm font-semibold">Envios automáticos</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={c.pausado} onChange={(e) => set({ pausado: e.target.checked })} />
            Pausar todos os envios (fila e follow-ups)
          </label>
          <Campo label="Limite por dia" dica="Abordagens + follow-ups. Chip novo: comece com 20 e suba aos poucos. Envio só de seg a sáb, 08h–18h, com 4 a 9 min entre uma mensagem e outra.">
            <input type="number" min={1} max={200} value={c.limite_diario} onChange={(e) => set({ limite_diario: Number(e.target.value) })} className={`${input} w-28`} />
          </Campo>
          <Campo label="Número de WhatsApp da HYPE" dica="O número de prospecção — os botões da página de oferta abrem conversa com ele.">
            <input value={c.whatsapp_hype} onChange={(e) => set({ whatsapp_hype: e.target.value })} placeholder="63 99999-0000" className={input} />
          </Campo>
          <Campo label="Link da sua página de oferta (opcional)" dica="Em branco = usa a página de oferta do próprio Hub (/oferta/nome-da-empresa), já personalizada.">
            <input value={c.oferta_url} onChange={(e) => set({ oferta_url: e.target.value })} placeholder="https://…" className={input} />
          </Campo>
        </Card>

        <Card className="flex flex-col gap-3 p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Mensagens</h2>
          <p className="text-[11px] text-zinc-500">Variáveis: {"{nome}"} {"{nota}"} {"{avaliacoes}"} {"{cidade}"} {"{link}"} (prévia), {"{oferta}"} (página de oferta) e {"{oferta_essencial}"} (oferta só do site, R$397). Quem responder ou pedir pra sair não recebe mais nada.</p>
          <div className="grid gap-3 lg:grid-cols-3">
            <Campo label="Abordagem">
              <textarea value={c.mensagem_abordagem} onChange={(e) => set({ mensagem_abordagem: e.target.value })} rows={7} className={area} />
            </Campo>
            <Campo label="Follow-up do dia 2 (sem resposta)">
              <textarea value={c.followup_1} onChange={(e) => set({ followup_1: e.target.value })} rows={7} className={area} />
            </Campo>
            <Campo label="Dia 5 — downsell Essencial (sem resposta)">
              <textarea value={c.followup_2} onChange={(e) => set({ followup_2: e.target.value })} rows={7} className={area} />
            </Campo>
          </div>
          <p className="text-[11px] text-zinc-500">24h depois da mensagem do dia 5, sem resposta, a empresa vai pra Perdido e a prévia é apagada (volta se ela responder depois).</p>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <h2 className="text-sm font-semibold">Financeiro (InfinitePay)</h2>
          <Campo label="Sua InfiniteTag" dica="O seu @ da InfinitePay, sem o $ (aparece no app, no seu perfil).">
            <input value={c.infinitepay_handle} onChange={(e) => set({ infinitepay_handle: e.target.value })} placeholder="hype-sites" className={input} />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Entrega expressa em 2h (R$)">
              <input type="number" min={1} value={c.ativacao_valor} onChange={(e) => set({ ativacao_valor: Number(e.target.value) })} className={input} />
            </Campo>
            <Campo label="Mandar o link quantos dias antes">
              <input type="number" min={0} max={15} value={c.cobranca_dias_antes} onChange={(e) => set({ cobranca_dias_antes: Number(e.target.value) })} className={input} />
            </Campo>
          </div>
          <Campo label="Mensagem da cobrança" dica="Variáveis: {empresa} {valor} {vencimento} {link}. Vai pelo WhatsApp da HYPE. No dia do vencimento sai um lembrete e, 3 dias depois, o aviso de atraso (e você recebe um alerta).">
            <textarea value={c.cobranca_msg} onChange={(e) => set({ cobranca_msg: e.target.value })} rows={4} className={area} />
          </Campo>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <h2 className="text-sm font-semibold">Sites dos clientes (Cloudflare)</h2>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="ID da conta (Account ID)">
              <input value={c.cf_account_id} onChange={(e) => set({ cf_account_id: e.target.value })} className={input} />
            </Campo>
            <Campo label="ID do KV (namespace SITES)">
              <input value={c.cf_kv_id} onChange={(e) => set({ cf_kv_id: e.target.value })} className={input} />
            </Campo>
          </div>
          <Campo label="Token da API" dica="Permissões: Workers KV Storage (Edit) e Workers Scripts (Edit).">
            <input value={c.cf_api_token} onChange={(e) => set({ cf_api_token: e.target.value })} type="password" autoComplete="off" className={input} />
          </Campo>
          <Campo label="Nome do Worker">
            <input value={c.cf_worker} onChange={(e) => set({ cf_worker: e.target.value })} className={input} />
          </Campo>
          <div>
            <Btn small onClick={() => void navigator.clipboard.writeText(WORKER_CODE).then(() => setMsg({ ok: true, t: "Código do Worker copiado. Cole na Cloudflare e clique em Deploy." }))}>
              📋 Copiar código do Worker
            </Btn>
          </div>
        </Card>

        <Card className="flex flex-col gap-3 p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Meta Ads da HYPE (app próprio)</h2>
          <Campo label="Token do usuário do sistema" dica="Token do app da HYPE (separado da SPEED), o mesmo que você usava no meta_anderson. Em branco = a aba Tráfego só mostra a tabela, com o token da SPEED.">
            <input value={c.meta_token} onChange={(e) => set({ meta_token: e.target.value })} type="password" autoComplete="off" className={input} />
          </Campo>
          <div className="flex flex-wrap items-center gap-3">
            <Btn primary onClick={() => void salvarToken()}>Salvar e testar token</Btn>
            {token ? <span role="status" className={`text-sm ${token.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{token.t}</span> : null}
          </div>
        </Card>

        <ConfigMeta />

        <Card className="flex flex-col gap-3 p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">IA de dúvidas (Groq)</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={c.ia_ativa} onChange={(e) => set({ ia_ativa: e.target.checked })} />
            Ligada — responde dúvidas simples e te chama quando a pessoa quiser fechar, negociar ou falar com você
          </label>
          <Campo label="O que a IA sabe" dica="Ela só responde com base neste texto. Não coloque nada que você não queira que ela diga.">
            <textarea value={c.ia_base} onChange={(e) => set({ ia_base: e.target.value })} rows={9} className={area} />
          </Campo>
        </Card>
      </div>
    </div>
  );
}
