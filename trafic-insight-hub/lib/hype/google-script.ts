// Etapa 375: script do Google Ads (Ferramentas → Ações em massa → Scripts). Funciona numa conta só ou numa conta de
// administrador (MCC, lê todas as contas). Agendar 1 vez por dia, de manhã (ex.: 7h). Manda pro Hub: gasto/conversões (hoje, ontem, mês),
// campanhas ativas, orçamento diário, status da conta e o limite de pagamento (só contas com fatura mensal).
export function scriptGoogle(url: string): string {
  return `// HYPE — métricas do Google Ads para o Trafic Insight Hub
// Agende para rodar "Diariamente", de manhã (ex.: 7h). Não altere a linha do endereço.
var HUB_URL = "${url}";

function main() {
  var fotos = [];
  if (typeof AdsManagerApp !== "undefined") {
    var contas = AdsManagerApp.accounts().get();
    while (contas.hasNext()) {
      var conta = contas.next();
      AdsManagerApp.select(conta);
      try { fotos.push(foto()); } catch (e) { Logger.log(conta.getCustomerId() + ": " + e); }
    }
  } else {
    fotos.push(foto());
  }
  var res = UrlFetchApp.fetch(HUB_URL, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ contas: fotos }),
    muteHttpExceptions: true
  });
  Logger.log("Hub respondeu " + res.getResponseCode() + ": " + res.getContentText());
}

function primeira(q) {
  var it = AdsApp.search(q);
  return it.hasNext() ? it.next() : null;
}

function metricas(periodo) {
  var r = primeira("SELECT metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM customer WHERE segments.date DURING " + periodo);
  var m = (r && r.metrics) || {};
  return {
    gasto: Number(m.costMicros || 0) / 1000000,
    cliques: Number(m.clicks || 0),
    impressoes: Number(m.impressions || 0),
    conversoes: Number(m.conversions || 0)
  };
}

function foto() {
  var conta = AdsApp.currentAccount();
  var c = primeira("SELECT customer.descriptive_name, customer.currency_code, customer.status FROM customer");
  var ativas = 0, orcamento = 0;
  var it = AdsApp.search("SELECT campaign.id, campaign_budget.amount_micros FROM campaign WHERE campaign.status = 'ENABLED' AND campaign.serving_status = 'SERVING'");
  while (it.hasNext()) {
    var row = it.next();
    ativas++;
    orcamento += Number((row.campaignBudget && row.campaignBudget.amountMicros) || 0) / 1000000;
  }
  var comImpressao = 0;
  var it2 = AdsApp.search("SELECT campaign.id, metrics.impressions FROM campaign WHERE campaign.status = 'ENABLED' AND segments.date DURING TODAY AND metrics.impressions > 0");
  while (it2.hasNext()) { it2.next(); comImpressao++; }
  var limite = null;
  try {
    var b = primeira("SELECT account_budget.status, account_budget.approved_spending_limit_micros, account_budget.amount_served_micros FROM account_budget WHERE account_budget.status = 'APPROVED'");
    if (b && b.accountBudget) {
      limite = {
        status: b.accountBudget.status,
        aprovado: b.accountBudget.approvedSpendingLimitMicros ? Number(b.accountBudget.approvedSpendingLimitMicros) / 1000000 : null,
        gasto: b.accountBudget.amountServedMicros ? Number(b.accountBudget.amountServedMicros) / 1000000 : null
      };
    }
  } catch (e) { /* conta pré-paga: sem orçamento de conta */ }
  return {
    conta_id: conta.getCustomerId(),
    nome: c && c.customer ? c.customer.descriptiveName : conta.getName(),
    moeda: c && c.customer ? c.customer.currencyCode : "BRL",
    status: c && c.customer ? c.customer.status : "",
    hoje: metricas("TODAY"),
    ontem: metricas("YESTERDAY"),
    mes: metricas("THIS_MONTH"),
    campanhas_ativas: ativas,
    campanhas_sem_impressao_hoje: Math.max(0, ativas - comImpressao),
    orcamento_diario: orcamento,
    limite: limite,
    hora_conta: Number(Utilities.formatDate(new Date(), conta.getTimeZone(), "H"))
  };
}
`;
}
