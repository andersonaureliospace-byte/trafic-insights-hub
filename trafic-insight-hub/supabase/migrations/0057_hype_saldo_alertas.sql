-- Etapa 376: HYPE — saldo estimado do Google Ads (saldo informado/recargas − gasto do script) e avisos de tráfego no WhatsApp.
-- Pode ser rodado mais de uma vez.

alter table hype_contas_ads add column if not exists saldo_estimado numeric;          -- null = não acompanha saldo
alter table hype_contas_ads add column if not exists saldo_atualizado_em timestamptz;
alter table hype_contas_ads add column if not exists google_ultimo_mes text;          -- AAAA-MM da última foto
alter table hype_contas_ads add column if not exists google_ultimo_gasto_mes numeric; -- gasto do mês na última foto
alter table hype_contas_ads add column if not exists alerta_assinatura text;          -- problemas já avisados (pra não repetir)
alter table hype_contas_ads add column if not exists alerta_enviado_em timestamptz;

alter table hype_config add column if not exists alertas_trafego_em timestamptz;      -- última conferência de hora em hora
