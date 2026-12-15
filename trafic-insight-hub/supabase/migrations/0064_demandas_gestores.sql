-- Dez/2026: Demandas aos gestores — cada aviso enviado (investimento, oferta sem criativo, CPA alto) vira uma
-- demanda que a API da Meta confere sozinha (no botão "Conferir" e todo dia por volta das 16h).
create table if not exists estr_demandas_gestor (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ad_account_id text not null,
  client_name text,
  responsavel text,
  tipo text not null,            -- invest_baixo | invest_diario | invest_acima | oferta | cpa
  titulo text not null,          -- o que foi pedido, em português
  alvo jsonb not null default '{}'::jsonb, -- { orcamento_min } | { orcamento_max } | { ofertas: [...] } | { desde }
  status text not null default 'aberta', -- aberta | concluida | cancelada
  resultado text,                -- o que a última conferência encontrou
  conferido_em timestamptz,
  concluido_em timestamptz,
  concluido_por text,            -- api | manual
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists estr_demandas_gestor_user_idx on estr_demandas_gestor (user_id, status, created_at desc);
-- uma demanda aberta por conta e tipo (um aviso novo atualiza a que já existe)
create unique index if not exists estr_demandas_gestor_aberta_idx on estr_demandas_gestor (user_id, ad_account_id, tipo) where status = 'aberta';

alter table estr_demandas_gestor enable row level security;
drop policy if exists "demandas_gestor_dono" on estr_demandas_gestor;
create policy "demandas_gestor_dono" on estr_demandas_gestor for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
