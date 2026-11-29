"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { HypeHeader } from "@/components/hype/shell";
import { Btn, Card, fmtBRL } from "@/components/estrategia/ui";

// Etapa 372: Clientes da HYPE — quem fechou. Lista com plano, status e leads do mês; ficha com o WhatsApp do cliente
// (Uazapi), palavra-chave da avaliação, mensagens automáticas e cobrança.

interface Cli {
  id: string;
  nome: string;
  plano: "essencial" | "profissional" | "completo";
  status: "ativacao" | "ativo" | "pausado" | "cancelado";
  dominio: string;
  whatsapp: string;
  place_id: string | null;
  crm_instance_id: string | null;
  uazapi_url: string;
  uazapi_token: string;
  tem_token: boolean;
  palavra_chave: string;
  msg_boas_vindas: string;
  msg_followup: string;
  msg_avaliacao: string;
  mensalidade: number;
  vencimento_dia: number;
  slug: string | null;
  cidade: string;
  nicho: string;
  crm_token: string | null;
  leads_mes: number;
  publicado_em: string | null;
  publicacao_erro: string | null;
}

const PLANO: Record<Cli["plano"], string> = { essencial: "Essencial", profissional: "Profissional", completo: "Completo" };
const STATUS: Record<Cli["status"], { t: string; c: string }> = {
  ativacao: { t: "Em ativação", c: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  ativo: { t: "Ativo", c: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  pausado: { t: "Pausado", c: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300" },
  cancelado: { t: "Cancelado", c: "bg-red-500/15 text-red-700 dark:text-red-300" },
};
const input = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#141924]";
const area = "rounded-lg border border-zinc-300 bg-white p-2.5 text-sm dark:border-white/10 dark:bg-[#141924]";

function Campo({ label, dica, children }: { label: string; dica?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      {children}
      {dica ? <span className="text-[11px]">{dica}</span> : null}
    </label>
  );
}

function Ficha({ c, onClose, onSaved }: { c: Cli; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Cli>(c);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const set = (p: Partial<Cli>) => setF((cur) => ({ ...cur, ...p }));
  const auto = f.plano !== "essencial";
  const site = f.slug ? `${typeof window === "undefined" ? "" : window.location.origin}/p/${f.slug}` : "";

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    const d = await fetch("/api/hype/clientes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) }).then((r) => r.json());
    setSalvando(false);
    if (d.error) setMsg({ ok: false, t: d.error });
    else {
      setMsg({ ok: true, t: "Ficha salva." });
      onSaved();
    }
  }
  async function publicar() {
    setMsg({ ok: true, t: "Publicando… (salvando a ficha antes)" });
    const s1 = await fetch("/api/hype/clientes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) }).then((r) => r.json());
    if (s1.error) return setMsg({ ok: false, t: s1.error });
    const d = await fetch("/api/hype/clientes/publicar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: f.id }) }).then((r) => r.json());
    if (d.error) return setMsg({ ok: false, t: d.error });
    setMsg({ ok: !d.avisos?.length, t: d.avisos?.length ? d.avisos.join(" ") : `Site no ar em https://${d.dominio}` });
    onSaved();
  }

  // Etapa 374: sem taxa de implantação — no fechamento vai o link da 1ª mensalidade (e, se ele quiser, da entrega expressa)
  async function cobrar(tipo: "primeira" | "ativacao", enviar: boolean) {
    setMsg(null);
    const d = await fetch("/api/hype/cobrancas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cliente_id: f.id, tipo, enviar }) }).then((r) => r.json());
    if (d.error) return setMsg({ ok: false, t: d.error });
    if (!enviar && d.cobranca?.link_url) await navigator.clipboard.writeText(d.cobranca.link_url).catch(() => {});
    const qual = tipo === "primeira" ? "da 1ª mensalidade" : "da entrega expressa";
    setMsg({ ok: true, t: enviar ? `Link ${qual} enviado no WhatsApp do cliente.` : `Link ${qual} copiado.` });
  }

  async function whatsapp(acao: "testar" | "webhook") {
    setMsg(null);
    const d = await fetch("/api/hype/clientes/whatsapp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: f.id, acao }) }).then((r) => r.json());
    setMsg(d.error ? { ok: false, t: d.error } : { ok: !!d.ok, t: d.mensagem });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-[#0d1119]" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Ficha de ${f.nome}`}>
        <header className="flex items-center gap-2 border-b border-zinc-200 bg-white p-3 dark:border-white/10 dark:bg-[#10141d]">
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{f.nome}</div>
            <div className="text-xs text-zinc-500">{[f.nicho, f.cidade].filter(Boolean).join(" · ")}</div>
          </div>
          {msg ? <span className={`max-w-xs text-xs ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.t}</span> : null}
          <Btn primary onClick={() => void salvar()} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</Btn>
          <button onClick={onClose} aria-label="Fechar" className="h-8 w-8 rounded-md text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">✕</button>
        </header>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <Card className="grid gap-3 p-4 sm:grid-cols-2">
            <Campo label="Nome">
              <input value={f.nome} onChange={(e) => set({ nome: e.target.value })} className={input} />
            </Campo>
            <Campo label="Status">
              <select value={f.status} onChange={(e) => set({ status: e.target.value as Cli["status"] })} className={input}>
                {Object.entries(STATUS).map(([k, v]) => (
                  <option key={k} value={k}>{v.t}</option>
                ))}
              </select>
            </Campo>
            <Campo label="Plano">
              <select value={f.plano} onChange={(e) => set({ plano: e.target.value as Cli["plano"] })} className={input}>
                <option value="essencial">Essencial (downsell) — só o site + botão do WhatsApp</option>
                <option value="profissional">Profissional — formulário, lead na hora, CRM, avaliação</option>
                <option value="completo">Completo — Profissional + follow-up 15 min + Google Ads</option>
              </select>
            </Campo>
            <Campo label="Domínio" dica="Ex.: marmorariasaojose.com.br (sem www e sem https).">
              <input value={f.dominio} onChange={(e) => set({ dominio: e.target.value })} className={input} />
            </Campo>
            <Campo label="Mensalidade (R$)">
              <input type="number" min={0} value={f.mensalidade} onChange={(e) => set({ mensalidade: Number(e.target.value) })} className={input} />
            </Campo>
            <Campo label="Dia do vencimento">
              <input type="number" min={1} max={28} value={f.vencimento_dia} onChange={(e) => set({ vencimento_dia: Number(e.target.value) })} className={input} />
            </Campo>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              {site ? (
                <a href={site} target="_blank" rel="noopener" className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">Abrir site</a>
              ) : null}
              {f.crm_instance_id ? (
                <a href={`/hype/crm?instancia=${f.crm_instance_id}`} className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">Abrir CRM</a>
              ) : null}
              {f.crm_token ? (
                <button
                  onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/c/${f.crm_token}`).then(() => setMsg({ ok: true, t: "Link do CRM copiado (pra mandar pro cliente)." }))}
                  className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"
                >
                  Copiar link do CRM pro cliente
                </button>
              ) : null}
            </div>
          </Card>

          <Card className="flex flex-col gap-3 p-4">
            <h3 className="text-sm font-semibold">Site no domínio e cobrança</h3>
            <div className="flex flex-wrap gap-2">
              <Btn small primary onClick={() => void publicar()}>{f.publicado_em ? "🔄 Atualizar site no domínio" : "🚀 Publicar site no domínio"}</Btn>
              <Btn small onClick={() => void cobrar("primeira", true)}>Enviar link da 1ª mensalidade</Btn>
              <Btn small onClick={() => void cobrar("primeira", false)}>Copiar</Btn>
              <Btn small onClick={() => void cobrar("ativacao", true)}>Enviar link da entrega expressa (2h)</Btn>
            </div>
            <p className="text-[11px] text-zinc-500">
              {f.publicado_em
                ? `Publicado em ${new Date(f.publicado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${f.dominio ? ` · https://${f.dominio}` : ""}`
                : "Antes de publicar: domínio registrado, adicionado na Cloudflare e com os nameservers trocados no Registro.br."}
            </p>
            {f.publicacao_erro ? <p className="text-xs text-amber-600 dark:text-amber-400">{f.publicacao_erro}</p> : null}
            <p className="text-[11px] text-zinc-500">As mensalidades são geradas e enviadas sozinhas (veja Financeiro). Para valer, deixe o status como Ativo.</p>
          </Card>

          <Card className="flex flex-col gap-3 p-4">
            <h3 className="text-sm font-semibold">WhatsApp do cliente</h3>
            <Campo label="Número do cliente" dica="Usado no botão do WhatsApp do site.">
              <input value={f.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} className={input} />
            </Campo>
            {auto ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo label="Endereço da instância (Uazapi)">
                    <input value={f.uazapi_url} onChange={(e) => set({ uazapi_url: e.target.value })} placeholder="https://…" className={input} />
                  </Campo>
                  <Campo label="Token da instância do cliente" dica={f.tem_token ? "Já cadastrado — deixe ••••, ou cole um novo." : undefined}>
                    <input value={f.uazapi_token} onChange={(e) => set({ uazapi_token: e.target.value })} type="password" autoComplete="off" className={input} />
                  </Campo>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Btn small onClick={() => void whatsapp("testar")}>Testar conexão</Btn>
                  <Btn small onClick={() => void whatsapp("webhook")}>Ligar recebimento (respostas + palavra-chave)</Btn>
                </div>
                <p className="text-[11px] text-zinc-500">Salve antes de testar. Por enquanto você cria a instância na Uazapi e o cliente lê o QR code com você.</p>
              </>
            ) : (
              <p className="text-xs text-zinc-500">Plano Essencial: só o botão do WhatsApp no site, sem automações.</p>
            )}
          </Card>

          {auto ? (
            <Card className="flex flex-col gap-3 p-4">
              <h3 className="text-sm font-semibold">Mensagens automáticas</h3>
              <p className="text-[11px] text-zinc-500">Variáveis: {"{lead}"} (primeiro nome de quem pediu), {"{empresa}"} e {"{link}"} (link de avaliação do Google). Em branco = mensagem padrão.</p>
              <Campo label="Assim que o lead preenche o formulário">
                <textarea value={f.msg_boas_vindas} onChange={(e) => set({ msg_boas_vindas: e.target.value })} rows={3} placeholder="Olá, {lead}! Aqui é da {empresa}. Recebemos seu pedido pelo site e já vamos te atender. Como podemos ajudar?" className={area} />
              </Campo>
              {f.plano === "completo" ? (
                <Campo label="Follow-up se o lead não responder em 15 min (uma vez só)">
                  <textarea value={f.msg_followup} onChange={(e) => set({ msg_followup: e.target.value })} rows={2} placeholder="Oi, {lead}! Conseguiu ver nossa mensagem? Estamos à disposição pra te atender. 😊" className={area} />
                </Campo>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
                <Campo label="Palavra-chave da avaliação" dica="Quando o cliente escrever isso numa conversa, o lead recebe o link de avaliação 24h depois.">
                  <input value={f.palavra_chave} onChange={(e) => set({ palavra_chave: e.target.value })} className={input} />
                </Campo>
                <Campo label="Mensagem do link de avaliação">
                  <textarea value={f.msg_avaliacao} onChange={(e) => set({ msg_avaliacao: e.target.value })} rows={2} placeholder="Oi, {lead}! Obrigado pela confiança na {empresa}. Se puder, deixe sua avaliação no Google, ajuda muito: {link}" className={area} />
                </Campo>
              </div>
              {!f.place_id ? <p className="text-xs text-red-600 dark:text-red-400">Cliente sem ID do Google: o link de avaliação não pode ser montado.</p> : null}
            </Card>
          ) : null}
        </div>
      </aside>
    </div>
  );
}

export function Clientes() {
  const [lista, setLista] = useState<Cli[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const d = await fetch("/api/hype/clientes", { cache: "no-store" }).then((r) => r.json());
    if (d.error) setErro(d.error);
    else setLista(d.clientes as Cli[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    void carregar();
    const abrir = new URLSearchParams(window.location.search).get("abrir");
    if (abrir) setAberto(abrir);
  }, [carregar]);

  const ativos = (lista ?? []).filter((c) => c.status === "ativo" || c.status === "ativacao");
  const mrr = ativos.reduce((n, c) => n + Number(c.mensalidade || 0), 0);
  const atual = lista?.find((c) => c.id === aberto) ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title="Clientes" sub={`${ativos.length} ativo${ativos.length === 1 ? "" : "s"} · receita recorrente ${fmtBRL(mrr)}/mês · novos clientes entram pelo botão "Virar cliente" da Prospecção`}>
        <Btn onClick={() => void carregar()}>↻ Atualizar</Btn>
      </HypeHeader>
      <div className="p-4 lg:p-6">
        {erro ? <p className="text-sm text-red-600">{erro}</p> : null}
        {lista == null && !erro ? <p className="text-sm text-zinc-500">Carregando…</p> : null}
        {lista?.length === 0 ? <p className="text-sm text-zinc-500">Nenhum cliente ainda. Quando uma empresa fechar, use &quot;Virar cliente&quot; no card dela na Prospecção.</p> : null}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {lista?.map((c) => (
            <button key={c.id} onClick={() => setAberto(c.id)} className="text-left">
              <Card className="h-full p-4 transition-colors hover:border-blue-400">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 truncate font-semibold">{c.nome}</div>
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS[c.status].c}`}>{STATUS[c.status].t}</span>
                </div>
                <div className="mt-1 text-xs text-zinc-500">{[c.nicho, c.cidade].filter(Boolean).join(" · ")}</div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span>{PLANO[c.plano]} · <b>{fmtBRL(Number(c.mensalidade))}</b>/mês</span>
                  <span>vence dia {c.vencimento_dia}</span>
                  <span><b className="tabular-nums">{c.leads_mes}</b> lead{c.leads_mes === 1 ? "" : "s"} no mês</span>
                </div>
                {c.plano !== "essencial" && !c.tem_token ? <div className="mt-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">⚠ WhatsApp do cliente não conectado</div> : null}
              </Card>
            </button>
          ))}
        </div>
      </div>
      {atual ? <Ficha key={atual.id} c={atual} onClose={() => setAberto(null)} onSaved={() => void carregar()} /> : null}
    </div>
  );
}
