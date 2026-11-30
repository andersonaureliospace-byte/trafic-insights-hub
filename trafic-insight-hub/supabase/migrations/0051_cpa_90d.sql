-- Etapa 356: CPA médio dos últimos 90 dias de cada conta (ficha do cliente). Calculado UMA vez por mês (dia 1, n8n
-- → /api/public/hooks/cpa-90d-tick), com os 90 dias até o último dia do mês anterior. Pode ser rodado mais de uma vez.
alter table account_bindings add column if not exists cpa_90d numeric;          -- arredondado pra cima (real inteiro)
alter table account_bindings add column if not exists cpa_90d_exact numeric;    -- valor exato (gasto ÷ resultados)
alter table account_bindings add column if not exists cpa_90d_results numeric;  -- resultados no período
alter table account_bindings add column if not exists cpa_90d_period text;      -- "AAAA-MM-DD..AAAA-MM-DD"
alter table account_bindings add column if not exists cpa_90d_at timestamptz;   -- quando foi calculado
