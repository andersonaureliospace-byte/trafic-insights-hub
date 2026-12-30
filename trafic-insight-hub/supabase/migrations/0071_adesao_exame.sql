-- Dez/2026 (30/12): Adesão — exame de vista de cada loja (tem ou não tem, e o valor).
-- exame_tem: null = não informado, true = tem, false = não tem. exame_valor: em reais (0 = grátis, null = falta informar).
-- Pode ser rodado mais de uma vez.

alter table ofertas_adesao add column if not exists exame_tem boolean;
alter table ofertas_adesao add column if not exists exame_valor numeric(10,2);

-- Respostas que a IA leu sem ter a pergunta junto e deixou passar (ex.: "Aprovado!!!" da Muriaé): lê de novo.
update ofertas_adesao
   set lido_ate = null
 where mes = '2027-01-01' and situacao = 'aguardando' and not manual and lido_ate is not null;

notify pgrst, 'reload schema';
