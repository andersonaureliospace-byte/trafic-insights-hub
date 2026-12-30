// Dez/2026: Manual de Bonificação dos Gestores de Tráfego (Speed Digital, 2026). Fonte única das notas e dos textos:
// a Análise de performance usa CRITERIA pra pontuar e o menu "Manual de bonificação" mostra os mesmos valores.
export type Criterion = "carteira" | "operacional" | "evolucao" | "criticas" | "proatividade";
export type Option = { label: string; points: number };
export const CRITERIA: Array<{ id: Criterion; title: string; weight: number; options: Option[]; criterios: string[] }> = [
  {
    id: "carteira", title: "Performance da carteira", weight: 40,
    options: [{ label: "Acima de 80%", points: 40 }, { label: "Entre 70% e 79%", points: 30 }, { label: "Entre 50% e 69%", points: 15 }, { label: "Abaixo de 50%", points: 0 }],
    criterios: ["Percentual de contas dentro da meta definida"],
  },
  {
    id: "operacional", title: "Excelência operacional", weight: 20,
    options: [{ label: "Excelente", points: 20 }, { label: "Boa", points: 15 }, { label: "Regular", points: 10 }, { label: "Baixa", points: 5 }, { label: "Insatisfatória", points: 0 }],
    criterios: ["Organização das campanhas", "Atualização correta dos sistemas", "Cumprimento dos processos", "Atualização dos checklists", "Relatórios entregues", "Baixo índice de retrabalho", "Atenção aos detalhes", "Organização da carteira"],
  },
  {
    id: "evolucao", title: "Evolução das contas", weight: 15,
    options: [{ label: "Excelente", points: 15 }, { label: "Boa", points: 10 }, { label: "Parcial", points: 5 }, { label: "Sem evolução", points: 0 }],
    criterios: ["Contas que evoluíram de Crítica para Alta", "Contas que evoluíram de Alta para Média", "Contas que evoluíram de Média para Baixa", "Evolução consistente da carteira durante o mês"],
  },
  {
    id: "criticas", title: "Gestão das contas críticas", weight: 15,
    options: [{ label: "Excelente", points: 15 }, { label: "Boa", points: 10 }, { label: "Regular", points: 5 }, { label: "Sem evolução", points: 0 }],
    criterios: ["Redução do número de contas críticas", "Recuperação de contas críticas", "Cumprimento dos planos de ação", "Acompanhamento das prioridades", "Evolução das contas classificadas como críticas"],
  },
  {
    id: "proatividade", title: "Proatividade", weight: 10,
    options: [{ label: "Excelente", points: 10 }, { label: "Boa", points: 7 }, { label: "Regular", points: 4 }, { label: "Baixa", points: 0 }],
    criterios: ["Antecipação de problemas", "Sugestões de melhorias", "Sugestões de novos criativos", "Compartilhamento de ideias nos grupos dos gestores", "Proposição de novos testes", "Apoio à equipe", "Busca constante por evolução"],
  },
];

export const ERROS: Array<{ id: "leve" | "medio" | "grave" | "gravissimo"; label: string; desconto: string; exemplos: string[] }> = [
  { id: "leve", label: "Erro leve", desconto: "−1 ponto", exemplos: ["Atualização esquecida", "Checklist incompleto", "Pequeno atraso operacional"] },
  { id: "medio", label: "Erro médio", desconto: "−3 pontos", exemplos: ["Configuração incorreta", "Orçamento incorreto", "Promoção incorreta", "Falha operacional"] },
  { id: "grave", label: "Erro grave", desconto: "−8 pontos", exemplos: ["Orçamento muito discrepante do planejado", "Erro operacional que gere prejuízo relevante para a campanha", "Reincidência de erros já orientados", "Falha relevante de execução"] },
  { id: "gravissimo", label: "Erro gravíssimo", desconto: "Desclassificação", exemplos: ["Deixar uma conta de anúncios cair por negligência operacional", "Duplicar campanhas ou realizar testes repetitivos sem análise técnica ou justificativa", "Ocultação de erro", "Descumprimento deliberado dos processos", "Conduta que gere prejuízo relevante ao cliente ou à empresa"] },
];

export const TOPS = [{ label: "Top 1", valor: 700 }, { label: "Top 2", valor: 500 }, { label: "Top 3", valor: 400 }];
export const CATEGORIAS = [
  { label: "Espírito Speed", valor: 150, texto: "Comprometimento, responsabilidade, trabalho em equipe, comunicação, colaboração e postura profissional." },
  { label: "Excelência Operacional", valor: 150, texto: "Organização, baixo índice de erros, atualização dos sistemas, cumprimento dos processos, qualidade das entregas e atenção aos detalhes." },
  { label: "Proatividade do Mês", valor: 150, texto: "Antecipação de problemas, sugestões de melhorias e novos criativos, compartilhamento de ideias, propostas de testes e apoio à equipe." },
];
export const REGRAS = [
  "O ranking é apurado todo mês.",
  "A pontuação é a soma dos cinco critérios do Ranking Geral.",
  "Erros operacionais geram desconto na pontuação.",
  "Erro gravíssimo desclassifica do ranking do mês.",
  "As categorias especiais são avaliadas pela liderança.",
  "O mesmo gestor pode ganhar mais de uma premiação no mesmo mês.",
  "O resultado é divulgado no fechamento de cada mês.",
];
