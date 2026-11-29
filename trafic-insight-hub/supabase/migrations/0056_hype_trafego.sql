-- Etapa 375: HYPE — painel de tráfego dos clientes pessoais (Meta Ads e Google Ads), separado da SPEED.
-- Pode ser rodado mais de uma vez.

create table if not exists hype_contas_ads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plataforma text not null check (plataforma in ('meta', 'google')),
  conta_id text not null,                      -- Meta: só os números (sem act_) · Google: 123-456-7890 sem traços
  nome text not null default '',               -- nome da conta na plataforma
  cliente text not null default '',            -- como você chama o cliente
  verba_mensal numeric not null default 0,
  cpa_meta numeric,
  ativo boolean not null default true,
  google jsonb,                                -- última foto mandada pelo script do Google Ads
  google_sync_em timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, plataforma, conta_id)
);
create index if not exists hype_contas_ads_user_idx on hype_contas_ads (user_id, plataforma, ativo);

alter table hype_contas_ads enable row level security;
drop policy if exists "hype_contas_ads_own" on hype_contas_ads;
create policy "hype_contas_ads_own" on hype_contas_ads for all using (user_id = auth.uid()) with check (user_id = auth.uid());
