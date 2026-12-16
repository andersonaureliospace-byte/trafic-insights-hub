// Dez/2026: "Limpeza da madrugada" — 1x por dia (02h, em 3 lotes de 15 min). Em cada conta da carteira:
//   1) CONJUNTO ligado em que TODOS os criativos (anúncios) estão pausados, OU cuja CAMPANHA está pausada → pausa o conjunto
//      (dez/2026, 15/12: + campanha pausada);
//   2) CAMPANHA ligada em que TODOS os conjuntos estão pausados (contando os pausados no passo 1) → pausa a campanha.
// Só mexe no que já não estava entregando (nada que esteja rodando é pausado). Conjunto/campanha sem nenhum filho
// (recém-criado, em montagem) fica de fora. Arquivados/excluídos não contam. Pausas uma de cada vez (1,5 s entre elas).
// Dez/2026 (15/12): NÃO notifica mais (pedido do Anderson) — só pausa. O total fica no registro das Auditorias.

import { metaGetAll } from "@/lib/meta/client";
import { setEntitiesStatusSequential } from "@/lib/meta/status";
import type { Acc, CheckResult, Finding } from "./checks";

const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);
const VIVO = new Set(["ACTIVE", "PAUSED"]); // status próprio (o que a pessoa ligou/desligou); fora: ARCHIVED, DELETED

type Camp = { id: string; name?: string; status?: string };
type Adset = { id: string; name?: string; status?: string; campaign_id?: string };
type Ad = { id: string; status?: string; adset_id?: string };

export async function runLimpeza(token: string, accounts: Acc[], deadline: number): Promise<CheckResult> {
  const findings: Finding[] = []; // fica vazio: a limpeza não avisa ninguém
  let pausados = 0;
  const errors: string[] = [];
  let calls = 0;
  let skipped = 0;
  let checked = 0;

  for (const a of accounts) {
    if (Date.now() > deadline) { skipped++; continue; }
    try {
      const [camps, adsets, ads] = await Promise.all([
        metaGetAll<Camp>(token, `/${act(a.id)}/campaigns`, { fields: "id,name,status", limit: "500" }, 5),
        metaGetAll<Adset>(token, `/${act(a.id)}/adsets`, { fields: "id,name,status,campaign_id", limit: "500" }, 5),
        metaGetAll<Ad>(token, `/${act(a.id)}/ads`, { fields: "id,status,adset_id", limit: "500" }, 10),
      ]);
      calls += 3;
      // Segurança: lista no limite de páginas pode ter vindo cortada (um anúncio ligado poderia ter ficado de fora) → não mexe.
      if (ads.length >= 5000 || adsets.length >= 2500 || camps.length >= 2500) {
        errors.push(`${a.name}: conta grande demais pra conferir com segurança — pulada`);
        continue;
      }
      checked++;

      // 1) conjuntos ligados com todos os criativos pausados
      const adsPorConjunto = new Map<string, Ad[]>();
      for (const ad of ads) {
        if (!ad.adset_id || !VIVO.has(ad.status ?? "")) continue;
        adsPorConjunto.set(ad.adset_id, [...(adsPorConjunto.get(ad.adset_id) ?? []), ad]);
      }
      const campPausada = new Set(camps.filter((c) => c.status === "PAUSED").map((c) => c.id));
      const pausarConjuntos = adsets.filter((s) => {
        if (s.status !== "ACTIVE") return false;
        if (s.campaign_id && campPausada.has(s.campaign_id)) return true; // campanha pausada: o conjunto já não roda
        const filhos = adsPorConjunto.get(s.id) ?? [];
        return filhos.length > 0 && filhos.every((x) => x.status === "PAUSED");
      });
      const virouPausado = new Set(pausarConjuntos.map((s) => s.id));

      // 2) campanhas ligadas com todos os conjuntos pausados (já contando os do passo 1)
      const conjPorCamp = new Map<string, Adset[]>();
      for (const s of adsets) {
        if (!s.campaign_id || !VIVO.has(s.status ?? "")) continue;
        conjPorCamp.set(s.campaign_id, [...(conjPorCamp.get(s.campaign_id) ?? []), s]);
      }
      const pausarCampanhas = camps.filter((c) => {
        if (c.status !== "ACTIVE") return false;
        const filhos = conjPorCamp.get(c.id) ?? [];
        return filhos.length > 0 && filhos.every((s) => s.status === "PAUSED" || virouPausado.has(s.id));
      });

      const itens = [
        ...pausarConjuntos.map((s) => ({ id: s.id, type: "adset" as const, name: s.name ?? s.id })),
        ...pausarCampanhas.map((c) => ({ id: c.id, type: "campaign" as const, name: c.name ?? c.id })),
      ];
      if (!itens.length) continue;
      const res = await setEntitiesStatusSequential(token, itens.map(({ id, type }) => ({ id, type })), "PAUSED", 1500);
      calls += itens.length;

      pausados += res.filter((r) => r?.ok).length;
      const falhou = itens.filter((_, i) => !res[i]?.ok);
      if (falhou.length) errors.push(`${a.name}: não pausou ${falhou.map((f) => f.name).join(", ")}`.slice(0, 200));
    } catch (e) {
      errors.push(`${a.name}: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  return { findings, calls, skipped, errors, checked, count: pausados };
}
