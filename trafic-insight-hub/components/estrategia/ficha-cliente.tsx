"use client";

import { useCallback, useEffect, useState } from "react";
import { useEstr } from "./shell";
import { loadClientes, loadOfferFlags, saveOfferFlags, normId, type Cliente, type OfferFlags } from "./use-carteira";
import { Btn, fmtBRL } from "./ui";
import { DescricaoAsana } from "./descricao-asana";
import { usePriorityOptions } from "@/lib/priority-context";
import { NotasCliente } from "./notas-cliente";
import { calendarSP } from "@/lib/estrategia/calc";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { parseMoneyInput } from "@/lib/format";
import { GroupPicker } from "./auditorias-config";
import type { GroupRef } from "@/lib/estrategia/auditorias/config";

// Etapa 359: trocar o grupo de WhatsApp do cliente aqui na ficha.
function TrocarGrupo({ accountId, atual, onSaved }: { accountId: string; atual: string | null; onSaved: () => void }) {
  const [groups, setGroups] = useState<GroupRef[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const loadGroups = useCallback(() => {
    if (groups) return;
    fetch("/api/whatsapp/groups", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then((r) => r.json())
      .then((d) => setGroups(((d.groups ?? []) as Array<{ id: string; name: string }>).map((g) => ({ id: g.id, name: g.name }))))
      .catch(() => setGroups([]));
  }, [groups]);
  async function trocar(g: GroupRef | null) {
    if (!g) return;
    setSalvando(true);
    setErro(null);
    try {
      const d = await fetch("/api/estrategia/grupo-cliente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId, group: g }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      onSaved();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  return (
    <div className="flex flex-col gap-1">
      {atual ? <span>{atual}</span> : <span className="font-semibold text-red-600 dark:text-red-400">sem grupo ligado</span>}
      <GroupPicker value={null} groups={groups} onLoad={loadGroups} onChange={(g) => void trocar(g)} />
      {salvando ? <span className="text-xs text-zinc-500">Salvando…</span> : null}
      {erro ? <span className="text-xs text-red-600 dark:text-red-400">{erro}</span> : null}
    </div>
  );
}

// Etapa 296: ficha do cliente num componente só — usada em Clientes (coluna da direita) e no Acompanhamento (caixa
// grande que abre pelo 📝). Carrega tudo sozinha a partir do id da conta. "Cliente desde" saiu; o WhatsApp passou a
// ser editável; o grupo do WhatsApp mostra o grupo ligado de verdade (o do WhatsApp do Hub ou, se não tiver, o da ficha).

type Status = "ativo" | "inauguracao" | "pausado";
const STATUS_LABEL: Record<Status, string> = { ativo: "Ativo", inauguracao: "Inauguração", pausado: "Pausado" };
export const PAY_LABEL: Record<string, string> = { pix: "Pix (pré-paga)", hybrid: "Híbrida", boleto: "Boleto", card: "Cartão" };

export function statusOf(c: Cliente): Status {
  if (!c.active) return "pausado";
  if (c.priority === "inauguracao") return "inauguracao";
  return "ativo";
}

interface Form {
  name: string;
  responsible: string;
  status: Status;
  priority: string; // Etapa 319: prioridade editável na ficha ("" = sem prioridade)
  monthly: string;
  cpaTarget: string;
  payment: string;
  alertThreshold: string;
  whatsapp: string;
  whatsapp2: string; // nov/2026: segundo WhatsApp (opcional)
  comoChamar: string; // dez/2026: como chamar no relatório semanal
  nota: string; // dez/2026: nota pra IA do relatório (não vai pro cliente)
  exame: boolean;
  promo: boolean;
  sensivel: boolean;
  boletim: boolean; // 18/12/2026: Boletim diário no grupo do cliente
}

const num = parseMoneyInput;

const inputCls = "h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";
// Campo obrigatório sem preencher: borda vermelha
const pendCls = "h-9 w-full rounded-lg border border-red-500 bg-red-500/5 px-2.5 text-sm ring-1 ring-red-500/30 dark:bg-red-500/10";

// Etapa 340: o que precisa estar preenchido na ficha. O botão "Ficha" do Acompanhamento fica vermelho quando falta algo,
// e aqui dentro os campos vazios ficam com a borda vermelha.
export function pendenciasFicha(
  c: { responsible: string | null; priority: string | null; monthly: number | null; cpaTarget: number | null; whatsapp: string | null },
  pay: string | null | undefined,
  alertThreshold?: number | null,
): string[] {
  const out: string[] = [];
  if (!c.responsible) out.push("Responsável");
  if (!c.priority) out.push("Prioridade");
  if (c.monthly == null || c.monthly <= 0) out.push("Verba mensal");
  if (c.cpaTarget == null || c.cpaTarget <= 0) out.push("CPA ideal");
  if (!pay) out.push("Pagamento");
  if (["pix", "boleto", "hybrid"].includes(pay ?? "") && (alertThreshold == null || alertThreshold <= 0)) out.push("Limite para alerta de saldo");
  if (!c.whatsapp?.trim()) out.push("WhatsApp do cliente");
  return out;
}

function Field({ label, htmlFor, children, pend, alerta }: { label: string; htmlFor?: string; children: React.ReactNode; pend?: boolean; alerta?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className={`text-xs font-semibold tracking-wide uppercase ${pend || alerta ? "text-red-600 dark:text-red-400" : "text-zinc-500"}`}>
        {label}
        {pend ? " · falta preencher" : ""}
      </label>
      {children}
    </div>
  );
}

// Dez/2026: cliente mudou de conta de anúncio → leva a ficha inteira (verba, CPA ideal, responsável, prioridade, grupo,
// pagamento, sensível, ofertas, notas, descrição, feedbacks, solicitações, lembretes) pro ID novo.
function TrocarConta({ atual, nome }: { atual: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState("");
  const [achada, setAchada] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const digitos = novo.replace(/\D/g, "");

  async function verificar() {
    setBusy(true);
    setErro(null);
    setAchada(null);
    try {
      if (digitos === atual) throw new Error("Esse já é o ID atual do cliente.");
      const d = await fetch(`/api/meta/account-lookup?id=${digitos}`, { cache: "no-store" }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setAchada({ id: String(d.account.account_id ?? digitos).replace(/^act_/, ""), name: String(d.account.name ?? "") });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function trocar() {
    if (!achada) return;
    setBusy(true);
    setErro(null);
    try {
      const d = await fetch("/api/estrategia/trocar-conta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ de: atual, para: achada.id }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      if (d.avisos?.length) window.alert(`Trocou, mas com avisos:\n${(d.avisos as string[]).join("\n")}`);
      // os números guardados no navegador ainda são da conta antiga
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith("estr_") && k.endsWith("_v1")) localStorage.removeItem(k);
      } catch {
        /* sem armazenamento */
      }
      window.location.reload();
    } catch (e) {
      setErro((e as Error).message);
      setBusy(false);
    }
  }

  if (!aberto)
    return (
      <button onClick={() => setAberto(true)} className="ml-2 text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline dark:hover:text-white">
        trocar
      </button>
    );
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-zinc-200 p-3 font-sans text-sm dark:border-white/10">
      <label htmlFor="trocar-conta" className="text-xs text-zinc-500">ID da conta nova (só os números)</label>
      <div className="flex gap-2">
        <input
          id="trocar-conta"
          value={novo}
          onChange={(e) => {
            setNovo(e.target.value);
            setAchada(null);
          }}
          placeholder="ex.: 1817594162856777"
          className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
        />
        <Btn small onClick={() => void verificar()} disabled={busy || digitos.length < 6}>{busy && !achada ? "…" : "Verificar"}</Btn>
      </div>
      {achada ? (
        <div className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">
          Trocar <b>{nome}</b> de <span className="font-mono">act_{atual}</span> para <b>{achada.name || achada.id}</b> (<span className="font-mono">act_{achada.id}</span>)?
          A ficha, verba, CPA ideal, responsável, prioridade, grupo, pagamento, notas e solicitações vão pra conta nova. A conta antiga sai do Hub.
        </div>
      ) : null}
      {erro ? <p className="text-xs text-red-600 dark:text-red-400">{erro}</p> : null}
      <div className="flex gap-2">
        <Btn small primary onClick={() => void trocar()} disabled={!achada || busy}>{busy && achada ? "Trocando…" : "Confirmar troca"}</Btn>
        <Btn small onClick={() => { setAberto(false); setNovo(""); setAchada(null); setErro(null); }} disabled={busy}>Cancelar</Btn>
      </div>
    </div>
  );
}

interface Dados {
  c: Cliente;
  pay: string | null;
  alertThreshold: number | null;
  flags: OfferFlags | undefined;
  sens: boolean;
  boletim: boolean;
  grupo: string | null;
}

async function carregar(id: string): Promise<Dados | null> {
  const [list, p, f, sv, chats, bv] = await Promise.all([
    loadClientes(),
    fetch("/api/pix-accounts", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    loadOfferFlags().catch(() => ({}) as Record<string, OfferFlags>),
    fetch("/api/estrategia/prefs?key=contas_sensiveis", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    fetch("/api/wa/chats", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    fetch("/api/estrategia/prefs?key=boletim_diario", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
  ]);
  const c = list.find((x) => x.id === normId(id));
  if (!c) return null;
  const payRow = ((p?.pixAccounts ?? []) as Array<{ ad_account_id: string; payment_type: string | null; alert_threshold: number | null }>).find((r) => normId(r.ad_account_id) === c.id);
  const chat = ((chats?.chats ?? []) as Array<{ chat_jid: string; name: string | null; ad_account_ids: string[] | null }>).find((x) =>
    (x.ad_account_ids ?? []).some((a) => normId(a) === c.id),
  );
  const sensMap = sv?.value && typeof sv.value === "object" ? (sv.value as Record<string, boolean>) : {};
  return { c, pay: payRow?.payment_type ?? null, alertThreshold: payRow?.alert_threshold ?? null, flags: f[c.id], sens: !!sensMap[c.id], boletim: !!((bv?.value ?? {}) as Record<string, boolean>)[c.id], grupo: chat?.name?.trim() || c.waGroup || null };
}

function formOf(d: Dados): Form {
  const { c } = d;
  return {
    name: c.name,
    responsible: c.responsible ?? "",
    status: statusOf(c),
    priority: c.priority && c.priority !== "inauguracao" ? c.priority : "",
    monthly: c.monthly != null ? String(c.monthly) : "",
    cpaTarget: c.cpaTarget != null ? String(c.cpaTarget) : "",
    payment: d.pay ?? "",
    alertThreshold: d.alertThreshold != null ? String(d.alertThreshold).replace(".", ",") : "",
    whatsapp: c.whatsapp ?? "",
    whatsapp2: c.whatsapp2 ?? "",
    comoChamar: c.comoChamar ?? "",
    nota: c.notaRelacionamento ?? "",
    exame: d.flags?.exame !== false, // Dez/2026: Exame obrigatório por padrão (desmarca quem não anuncia)
    promo: true, // Dez/2026: PROMO é obrigatória pra todas
    sensivel: d.sens,
    boletim: d.boletim,
  };
}

export function FichaCliente({
  id,
  onSaved,
  onArchived,
  titulo = true,
  descricao = true,
}: {
  id: string;
  onSaved?: () => void;
  onArchived?: () => void;
  titulo?: boolean; // mostra o nome + "Ficha do cliente" no topo
  descricao?: boolean; // mostra o "Descrição do Asana" (buscar/enviar) no fim
}) {
  const { gestores, role } = useEstr();
  const somenteLeitura = role === "gestor";
  const [boletimEnv, setBoletimEnv] = useState<"confirmar" | "enviando" | null>(null);
  const [boletimMsg, setBoletimMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { options } = usePriorityOptions();
  const [dados, setDados] = useState<Dados | null | undefined>(undefined);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await carregar(id);
      setDados(d);
      setForm(d ? formOf(d) : null);
    } catch (e) {
      setDados(null);
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega a ficha ao abrir (quem usa remonta por cliente)
    void load();
  }, [load]);

  async function patchBinding(c: Cliente, body: Record<string, unknown>) {
    const d = await fetch("/api/account-bindings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ad_account_id: c.rawId, ...body }),
    }).then((r) => r.json());
    if (d.error) throw new Error(d.error);
  }

  async function save() {
    if (!dados || !form) return;
    const cur = dados.c;
    setSaving(true);
    setMsg(null);
    try {
      if (!form.name.trim()) throw new Error("O nome do cliente não pode ficar vazio.");
      const body: Record<string, unknown> = {
        responsible: form.responsible || null,
        monthly_investment: num(form.monthly),
        cpa_target: num(form.cpaTarget),
      };
      if (form.name.trim() !== cur.name) body.client_name = form.name.trim();
      if (form.whatsapp.trim() !== (cur.whatsapp ?? "")) body.whatsapp_contact = form.whatsapp.trim() || null;
      if (form.whatsapp2.trim() !== (cur.whatsapp2 ?? "")) body.whatsapp_contact_2 = form.whatsapp2.trim() || null;
      if (form.comoChamar.trim() !== (cur.comoChamar ?? "")) body.como_chamar = form.comoChamar.trim() || null;
      if (form.nota.trim() !== (cur.notaRelacionamento ?? "")) body.nota_relacionamento = form.nota.trim() || null;
      const before = statusOf(cur);
      if (form.status !== before) {
        body.active = form.status !== "pausado";
        if (form.status === "inauguracao") body.priority = "inauguracao";
        else if (cur.priority === "inauguracao") body.priority = form.priority || null;
      }
      // Etapa 319: prioridade escolhida na mão (conta nova, por exemplo). Inauguração continua vindo do Status.
      if (form.status !== "inauguracao" && cur.priority !== "inauguracao" && form.priority !== (cur.priority ?? "")) body.priority = form.priority || null;
      await patchBinding(cur, body);
      const f0 = dados.flags;
      if (!f0 || (f0.exame !== false) !== form.exame || !f0.promo) {
        const latest = await loadOfferFlags().catch(() => ({}) as Record<string, OfferFlags>);
        await saveOfferFlags({ ...latest, [cur.id]: { exame: form.exame, promo: form.promo } });
      }
      if (dados.sens !== form.sensivel) {
        const latest = await fetch("/api/estrategia/prefs?key=contas_sensiveis", { cache: "no-store" }).then((r) => r.json());
        const next = { ...((latest?.value as Record<string, boolean> | null) ?? {}) };
        if (form.sensivel) next[cur.id] = true;
        else delete next[cur.id];
        const d = await fetch("/api/estrategia/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: "contas_sensiveis", value: next }) }).then((r) => r.json());
        if (d.error) throw new Error(d.error);
      }
      if (dados.boletim !== form.boletim) {
        const latest = await fetch("/api/estrategia/prefs?key=boletim_diario", { cache: "no-store" }).then((r) => r.json());
        const next = { ...((latest?.value as Record<string, boolean> | null) ?? {}) };
        if (form.boletim) next[cur.id] = true;
        else delete next[cur.id];
        const d = await fetch("/api/estrategia/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: "boletim_diario", value: next }) }).then((r) => r.json());
        if (d.error) throw new Error(d.error);
      }
      const alertThreshold = num(form.alertThreshold);
      if ((dados.pay ?? "") !== form.payment || dados.alertThreshold !== alertThreshold) {
        const d = await fetch("/api/pix-accounts", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ad_account_id: cur.rawId, payment_type: form.payment || null, alert_threshold: alertThreshold }),
        }).then((r) => r.json());
        if (d.error) throw new Error(d.error);
      }
      await load();
      setMsg({ ok: true, text: "Alterações salvas." });
      onSaved?.();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  // 18/12/2026: envio manual do boletim só desta conta (2 cliques: o 1º arma, o 2º manda).
  async function enviarBoletim() {
    if (!dados) return;
    if (boletimEnv !== "confirmar") { setBoletimEnv("confirmar"); setBoletimMsg(null); return; }
    setBoletimEnv("enviando");
    try {
      const d = await fetch("/api/estrategia/boletim/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountIds: [dados.c.id] }) }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      if (d.erros?.length) throw new Error(d.erros[0]);
      setBoletimMsg({ ok: true, text: "Boletim enviado." });
    } catch (e) {
      setBoletimMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBoletimEnv(null);
    }
  }

  async function archive(value: boolean) {
    if (!dados) return;
    setSaving(true);
    try {
      await patchBinding(dados.c, { archived: value });
      setConfirmArchive(false);
      if (onArchived) onArchived();
      else await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  if (dados === undefined) return <p className="text-sm text-zinc-500">Carregando a ficha…</p>;
  if (!dados || !form) return <p className="text-sm text-zinc-500">{msg?.text ?? "Cliente não encontrado."}</p>;
  const cur = dados.c;
  const prioLabel = cur.priority ? (options.find((o) => o.id === cur.priority)?.label ?? cur.priority) : "—";
  // pendências pelo que está no formulário agora (some na hora que você preenche)
  const pend = new Set(
    pendenciasFicha(
      {
        responsible: form.responsible || null,
        priority: form.status === "inauguracao" ? "inauguracao" : form.priority || null,
        monthly: num(form.monthly),
        cpaTarget: num(form.cpaTarget),
        whatsapp: form.whatsapp,
      },
      form.payment || null,
      num(form.alertThreshold),
    ),
  );
  const cls = (k: string) => (pend.has(k) ? pendCls : inputCls);

  return (
    <div className="flex flex-col gap-4">
      {titulo ? (
        <div>
          <h2 className="text-lg font-semibold">{cur.name}</h2>
          <div className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Ficha do cliente</div>
        </div>
      ) : null}
      {somenteLeitura ? (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-400/20 dark:bg-blue-400/10 dark:text-blue-200">
          Ficha em modo de visualização. Para alterar os dados, fale com o estrategista.
        </div>
      ) : null}
      {cur.archived ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-500">Cliente arquivado: não aparece nas telas nem entra nas automações. Os dados continuam guardados.</p>
          {!somenteLeitura ? <Btn primary onClick={() => void archive(false)} disabled={saving}>Trazer de volta</Btn> : null}
        </div>
      ) : (
        <>
          {pend.size > 0 ? (
            <div className="rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              <b>Falta preencher:</b> {[...pend].join(", ")}
            </div>
          ) : null}
          <Field label="Nome do cliente" htmlFor={`f-nome-${cur.id}`}>
            <input id={`f-nome-${cur.id}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={somenteLeitura} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Responsável" htmlFor={`f-resp-${cur.id}`} pend={pend.has("Responsável")}>
              <select id={`f-resp-${cur.id}`} value={form.responsible} onChange={(e) => setForm({ ...form, responsible: e.target.value })} disabled={somenteLeitura} className={cls("Responsável")}>
                <option value="">Sem responsável</option>
                {[...new Set([...gestores, ...(form.responsible ? [form.responsible] : [])])].map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </Field>
            <Field label="Status" htmlFor={`f-status-${cur.id}`}>
              <select id={`f-status-${cur.id}`} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Status })} disabled={somenteLeitura} className={inputCls}>
                {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                ))}
              </select>
            </Field>
            <Field label="Prioridade" htmlFor={`f-prio-${cur.id}`} pend={pend.has("Prioridade")}>
              <select
                id={`f-prio-${cur.id}`}
                value={form.status === "inauguracao" ? "inauguracao" : form.priority}
                disabled={somenteLeitura}
                onChange={(e) => {
                  const v = e.target.value;
                  // Inauguração aqui = Status "Inauguração" (é assim que o Hub guarda); trocar pra outra tira da inauguração
                  if (v === "inauguracao") setForm({ ...form, status: "inauguracao" });
                  else setForm({ ...form, priority: v, status: form.status === "inauguracao" ? "ativo" : form.status });
                }}
                title="A rotina de segunda e quinta recalcula pelo CPA quando a conta já tem gasto e CPA ideal (menos Inauguração)"
                className={cls("Prioridade")}
              >
                <option value="">Sem prioridade</option>
                <option value="inauguracao">Inauguração</option>
                {options
                  .filter((o) => o.id !== "inauguracao")
                  .map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Verba mensal (R$)" htmlFor={`f-verba-${cur.id}`} pend={pend.has("Verba mensal")}>
              <input id={`f-verba-${cur.id}`} inputMode="decimal" value={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.value })} disabled={somenteLeitura} className={cls("Verba mensal")} />
            </Field>
            {(() => {
              // Etapa 362: CPA ideal diferente do CPA médio de 90 dias (arredondado) → fica vermelho
              const ideal = num(form.cpaTarget);
              const diverge = !somenteLeitura && !pend.has("CPA ideal") && ideal != null && cur.cpa90d != null && Math.abs(ideal - cur.cpa90d) >= 0.005;
              return (
                <Field label={diverge ? `CPA ideal (R$) · 90 dias = ${fmtBRL(cur.cpa90d as number)}` : "CPA ideal (R$)"} htmlFor={`f-cpa-${cur.id}`} pend={pend.has("CPA ideal")} alerta={diverge}>
                  <input
                    id={`f-cpa-${cur.id}`}
                    inputMode="decimal"
                    value={form.cpaTarget}
                    onChange={(e) => setForm({ ...form, cpaTarget: e.target.value })}
                    disabled={somenteLeitura}
                    className={diverge ? pendCls : cls("CPA ideal")}
                    title={diverge ? `Diferente do CPA médio dos últimos 90 dias (${fmtBRL(cur.cpa90d as number)})` : undefined}
                  />
                </Field>
              );
            })()}
          </div>
          {num(form.monthly) ? (
            <div className="-mt-2 text-xs text-zinc-500">≈ {fmtBRL((num(form.monthly) as number) / calendarSP().daysInMonth)} por dia neste mês</div>
          ) : null}
          {/* Etapa 356: CPA médio dos últimos 90 dias — calculado no dia 1 de cada mês, arredondado pra cima */}
          {!somenteLeitura ? <Cpa90d c={cur} /> : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pagamento" htmlFor={`f-pay-${cur.id}`} pend={pend.has("Pagamento")}>
              <select id={`f-pay-${cur.id}`} value={form.payment} onChange={(e) => setForm({ ...form, payment: e.target.value })} disabled={somenteLeitura} className={cls("Pagamento")}>
                <option value="">Não definido</option>
                {Object.entries(PAY_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </Field>
            <Field label="WhatsApp do cliente" htmlFor={`f-wa-${cur.id}`} pend={pend.has("WhatsApp do cliente")}>
              <input
                id={`f-wa-${cur.id}`}
                inputMode="tel"
                placeholder="(00) 00000-0000"
                value={form.whatsapp}
                onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                disabled={somenteLeitura}
                className={cls("WhatsApp do cliente")}
              />
            </Field>
            <div />
            <Field label="2º WhatsApp (opcional)" htmlFor={`f-wa2-${cur.id}`}>
              <input
                id={`f-wa2-${cur.id}`}
                inputMode="tel"
                placeholder="Só se a conta anuncia com outro número"
                value={form.whatsapp2}
                onChange={(e) => setForm({ ...form, whatsapp2: e.target.value })}
                disabled={somenteLeitura}
                className={inputCls}
              />
            </Field>
          </div>
          {/* Dez/2026: relatório semanal personalizado — valem mais que os nomes descobertos no WhatsApp */}
          <Field label="Como chamar no relatório (opcional)" htmlFor={`f-chamar-${cur.id}`}>
            <input
              id={`f-chamar-${cur.id}`}
              placeholder="Ex.: Pedro · Seu Pedro e Cris"
              value={form.comoChamar}
              onChange={(e) => setForm({ ...form, comoChamar: e.target.value })}
              disabled={somenteLeitura}
              className={inputCls}
            />
          </Field>
          <Field label="Nota pra IA do relatório (não vai pro cliente)" htmlFor={`f-nota-${cur.id}`}>
            <textarea
              id={`f-nota-${cur.id}`}
              rows={2}
              placeholder="Ex.: dono gosta de números · não falar de valores com a gerente"
              value={form.nota}
              onChange={(e) => setForm({ ...form, nota: e.target.value })}
              disabled={somenteLeitura}
              className={inputCls}
            />
          </Field>
          {["pix", "boleto", "hybrid"].includes(form.payment) ? (
            <Field label="Limite para alerta de saldo (R$)" htmlFor={`f-limite-saldo-${cur.id}`} pend={pend.has("Limite para alerta de saldo")}>
              <input
                id={`f-limite-saldo-${cur.id}`}
                inputMode="decimal"
                placeholder="Ex.: 250"
                value={form.alertThreshold}
                onChange={(e) => setForm({ ...form, alertThreshold: e.target.value })}
                disabled={somenteLeitura}
                className={cls("Limite para alerta de saldo")}
              />
              <span className="text-xs text-zinc-500">Obrigatório para contas pré-pagas, boleto e híbridas.</span>
            </Field>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.sensivel} onChange={(e) => setForm({ ...form, sensivel: e.target.checked })} disabled={somenteLeitura} className="h-4 w-4 accent-blue-600" />
            Conta sensível <span className="text-xs text-zinc-500">(otimizar até as 09h)</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.boletim} onChange={(e) => setForm({ ...form, boletim: e.target.checked })} disabled={somenteLeitura} className="h-4 w-4 accent-blue-600" />
            Boletim diário <span className="text-xs text-zinc-500">(08h no grupo do cliente, seg a sáb{form.whatsapp2.trim() ? " · separado IVS/Clínica" : ""})</span>
          </label>
          {form.boletim && !dados?.grupo ? <span className="text-xs text-red-500">Sem grupo do cliente vinculado: o boletim não tem pra onde ir.</span> : null}
          {!somenteLeitura && dados?.grupo ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Btn onClick={() => void enviarBoletim()} disabled={boletimEnv === "enviando"}>
                {boletimEnv === "confirmar" ? `Confirmar envio no grupo "${dados.grupo}"` : boletimEnv === "enviando" ? "Enviando…" : "Enviar boletim agora"}
              </Btn>
              {boletimEnv === "confirmar" ? <button type="button" className="text-xs text-zinc-500 underline" onClick={() => setBoletimEnv(null)}>cancelar</button> : null}
              {boletimMsg ? <span className={`text-xs ${boletimMsg.ok ? "text-emerald-600" : "text-red-500"}`}>{boletimMsg.text}</span> : null}
            </div>
          ) : null}
          <Field label="Ofertas que a conta anuncia">
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
              <span className="flex items-center gap-2 text-zinc-500">
                <input type="checkbox" checked disabled className="h-4 w-4" /> GERAL (todas)
              </span>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.exame} onChange={(e) => setForm({ ...form, exame: e.target.checked })} disabled={somenteLeitura} className="h-4 w-4 accent-blue-600" />
                EXAME
              </label>
              <span className="flex items-center gap-2 text-zinc-500">
                <input type="checkbox" checked disabled className="h-4 w-4" /> PROMO (todas)
              </span>
            </div>
          </Field>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-zinc-500">Conta de anúncio</dt>
            <dd className="font-mono text-xs break-all">
              <a href={adsManagerUrl(cur.id)} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" className="text-blue-700 hover:underline dark:text-blue-300">
                act_{cur.id} ↗
              </a>
              {!somenteLeitura ? <TrocarConta atual={cur.id} nome={cur.name} /> : null}
            </dd>
            <dt className="text-zinc-500">Prioridade Asana</dt>
            <dd className="font-medium">{prioLabel}</dd>
            <dt className="text-zinc-500">Grupo WhatsApp</dt>
            <dd>
              {somenteLeitura ? (dados.grupo ?? <span className="font-semibold text-red-600 dark:text-red-400">sem grupo ligado</span>) : <TrocarGrupo accountId={cur.id} atual={dados.grupo} onSaved={() => void load()} />}
            </dd>
          </dl>
          <NotasCliente clienteId={cur.id} readOnly={somenteLeitura} />
          {msg ? <div className={`text-sm ${msg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.text}</div> : null}
          {!somenteLeitura ? <div className="flex items-center gap-2 border-t border-zinc-200 pt-4 dark:border-white/10">
            <div className="flex-1">
              <Btn primary onClick={() => void save()} disabled={saving}>{saving ? "Salvando…" : "Salvar alterações"}</Btn>
            </div>
            {confirmArchive ? (
              <>
                <Btn onClick={() => setConfirmArchive(false)}>Cancelar</Btn>
                <button
                  onClick={() => void archive(true)}
                  disabled={saving}
                  className="h-9 rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Arquivar
                </button>
              </>
            ) : (
              <Btn onClick={() => setConfirmArchive(true)} title="Arquivar cliente (some das telas, dá pra trazer de volta)">
                🗑 Arquivar
              </Btn>
            )}
          </div> : null}
          {confirmArchive && !somenteLeitura ? (
            <p className="text-xs text-zinc-500">O cliente some das telas e sai das automações. Nada é apagado: dá pra trazer de volta em &quot;Ver arquivados&quot;.</p>
          ) : null}
          {descricao ? <DescricaoAsana accountId={cur.rawId} clientName={cur.name} readOnly={somenteLeitura} /> : null}
        </>
      )}
    </div>
  );
}

// Etapa 356: CPA médio dos últimos 90 dias (só leitura). O valor grande é o arredondado pra cima; o exato fica ao lado.
function fmtYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return d && m && y ? `${d}/${m}/${y.slice(2)}` : ymd;
}
function Cpa90d({ c }: { c: { cpa90d: number | null; cpa90dExact: number | null; cpa90dPeriod: string | null } }) {
  const [since, until] = (c.cpa90dPeriod ?? "").split("..");
  const periodo = since && until ? `${fmtYmd(since)} a ${fmtYmd(until)}` : null;
  return (
    <div className="-mt-1 rounded-lg border border-zinc-200 px-3 py-2 dark:border-white/10" title="Calculado no dia 1 de cada mês com os últimos 90 dias. Arredondado pra cima no real inteiro.">
      <div className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">CPA médio 90 dias</div>
      {c.cpa90dPeriod == null ? (
        <div className="text-sm text-zinc-400">Ainda não calculado (sai no dia 1)</div>
      ) : c.cpa90d == null ? (
        <div className="text-sm text-zinc-400">Sem resultado no período{periodo ? ` (${periodo})` : ""}</div>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-base font-semibold tabular-nums">{fmtBRL(c.cpa90d)}</span>
          {c.cpa90dExact != null ? <span className="text-xs text-zinc-500 tabular-nums">exato {fmtBRL(c.cpa90dExact)}</span> : null}
          {periodo ? <span className="text-xs text-zinc-400">· {periodo}</span> : null}
        </div>
      )}
    </div>
  );
}
