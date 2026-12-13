// Dez/2026: quantos clientes estão em "Pendentes" na aba Feedback — a mesma regra da tela (app/(estrategia)/estrategia/feedback):
// Dez/2026: 1 feedback por cliente na semana pra todos (o Relatório semanal de segunda); quem tem envio programado não conta.
// Usado no cartão "Minhas pendências" do Acompanhamento.
export interface FeedbackBoardResumo {
  hoje: string;
  segunda: string;
  clientes: Array<{ id: string; responsible: string | null; sensivel: boolean }>;
  enviados: Array<{ ad_account_id: string }>;
  programados: Array<{ ad_account_id: string }>;
}

function diasDesde(a: string, b: string) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function contarFeedbacksPendentes(board: FeedbackBoardResumo, filtroCliente: (c: { responsible: string | null }) => boolean): number {
  const dia = diasDesde(board.segunda, board.hoje); // 0 = segunda … 6 = domingo
  const envios = new Map<string, number>();
  for (const e of board.enviados) envios.set(e.ad_account_id, (envios.get(e.ad_account_id) ?? 0) + 1);
  const prog = new Set(board.programados.map((p) => p.ad_account_id));
  return board.clientes.filter((c) => {
    if (!filtroCliente(c) || prog.has(c.id)) return false;
    const meta = 1; // Dez/2026: sensível também é 1 (antes 5)
    const liberados = meta < 5 ? meta : Math.min(5, dia + 1);
    return (envios.get(c.id) ?? 0) < liberados;
  }).length;
}
