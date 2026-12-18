// Dez/2026: "Limpeza da madrugada" — 1x por dia (01h às 03h30: 6 lotes, 30 min entre eles pra cota da Meta respirar).
// 18/12/2026 (pedido do Anderson): busca SÓ o que está ativo — nada de histórico pausado/arquivado — e regras simples:
//   • Conjunto ativo COM criativo ativo → mantém. Conjunto ativo só com criativos pausados ou com erro → pausa o conjunto.
//     (criativo "em análise" conta como ativo: conjunto novo esperando aprovação não é pausado)
//   • Campanha ativa COM conjunto ativo → mantém. Campanha ativa sem nenhum conjunto ativo (pausados, com erro ou
//     pausados no passo anterior) → pausa a campanha.
//   • Mantido de 15/12: conjunto ligado dentro de campanha pausada → pausa o conjunto.
// Segurança: se a limpeza fosse desligar TODAS as campanhas ativas da conta, não mexe e registra (conta inteira parada
// é decisão do gestor). Confere o tempo antes de cada conta e antes de cada pausa — o que não couber fica pra amanhã.
// Não notifica ninguém; o total fica no registro das Auditorias.

import { metaGetAll } from "@/lib/meta/client";
import { setEntitiesStatusSequential } from "@/lib/meta/status";
import type { Acc, CheckResult, Finding } from "./checks";

const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);
const filtro = (field: string, value: string[]) => JSON.stringify([{ field, operator: "IN", value }]);

// Ligado (status ACTIVE) com a hierarquia de cima também ligada — com ou sem problema de entrega.
const LIGADO = ["ACTIVE", "IN_PROCESS", "WITH_ISSUES", "PENDING_BILLING_INFO"];
// Criativo que conta como "ativo": rodando ou esperando aprovação. Fora: pausado, reprovado (DISAPPROVED) e com erro (WITH_ISSUES).
const CRIATIVO_VIVO = ["ACTIVE", "IN_PROCESS", "PENDING_REVIEW", "PREAPPROVED", "PENDING_BILLING_INFO"];
// Conjunto que segura a campanha ligada: ligado e sem erro.
const CONJUNTO_VIVO = new Set(["ACTIVE", "IN_PROCESS", "PENDING_BILLING_INFO"]);

type Camp = { id: string; name?: string; effective_status?: string };
type Adset = { id: string; name?: string; status?: string; effective_status?: string; campaign_id?: string };
type Ad = { id: string; adset_id?: string };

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
        metaGetAll<Camp>(token, `/${act(a.id)}/campaigns`, { fields: "id,name,effective_status", limit: "500", filtering: filtro("effective_status", LIGADO) }, 3),
        metaGetAll<Adset>(token, `/${act(a.id)}/adsets`, {
          fields: "id,name,status,effective_status,campaign_id",
          limit: "500",
          filtering: filtro("effective_status", [...LIGADO, "CAMPAIGN_PAUSED"]),
        }, 3),
        metaGetAll<Ad>(token, `/${act(a.id)}/ads`, { fields: "id,adset_id", limit: "500", filtering: filtro("effective_status", CRIATIVO_VIVO) }, 3),
      ]);
      calls += 3;
      checked++;

      const comCriativo = new Set(ads.map((x) => x.adset_id).filter(Boolean) as string[]);

      // 1) conjuntos ligados: campanha pausada, ou nenhum criativo ativo → pausa
      const conjuntosLigados = adsets.filter((s) => s.status === "ACTIVE");
      const pausarConjuntos = conjuntosLigados.filter((s) => s.effective_status === "CAMPAIGN_PAUSED" || !comCriativo.has(s.id));
      const virouPausado = new Set(pausarConjuntos.map((s) => s.id));

      // 2) campanhas ligadas sem nenhum conjunto ativo (sem erro) sobrando → pausa
      const campComConjunto = new Set(
        conjuntosLigados
          .filter((s) => !virouPausado.has(s.id) && CONJUNTO_VIVO.has(s.effective_status ?? ""))
          .map((s) => s.campaign_id)
          .filter(Boolean) as string[],
      );
      const pausarCampanhas = camps.filter((c) => !campComConjunto.has(c.id));

      // Segurança: desligaria a conta inteira → não mexe
      if (camps.length > 0 && pausarCampanhas.length === camps.length) {
        errors.push(`${a.name}: ficaria sem nenhuma campanha ativa — não mexi, confira a conta`.slice(0, 200));
        continue;
      }

      const itens = [
        ...pausarConjuntos.map((s) => ({ id: s.id, type: "adset" as const, name: s.name ?? s.id })),
        ...pausarCampanhas.map((c) => ({ id: c.id, type: "campaign" as const, name: c.name ?? c.id })),
      ];
      const falhou: string[] = [];
      for (let i = 0; i < itens.length; i++) {
        if (Date.now() > deadline) { errors.push(`${a.name}: sem tempo — ${itens.length - i} pausa(s) ficam pra amanhã`); break; }
        const [r] = await setEntitiesStatusSequential(token, [{ id: itens[i].id, type: itens[i].type }], "PAUSED");
        calls++;
        if (r?.ok) pausados++;
        else falhou.push(itens[i].name);
        if (i < itens.length - 1) await new Promise((res) => setTimeout(res, 1000));
      }
      if (falhou.length) errors.push(`${a.name}: não pausou ${falhou.join(", ")}`.slice(0, 200));
    } catch (e) {
      errors.push(`${a.name}: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  return { findings, calls, skipped, errors, checked, count: pausados };
}
