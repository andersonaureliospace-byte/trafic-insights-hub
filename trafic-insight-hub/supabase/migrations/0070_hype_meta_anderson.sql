-- Etapa 379: HYPE — sistema meta_anderson (antes em Python, no PC) dentro da aba Tráfego.
--   hype_meta_config  = chave secreta do app da HYPE (opcional) + pente fino diário (grupo e WhatsApp pessoal)
--   hype_meta_contas  = metas de custo, limite da auditoria, Instagram e destino do relatório de cada conta
--   hype_ig_historico = retratos do Instagram (seguidores, alcance, visitas)
--   hype_meta_acoes   = tudo que foi alterado/criado na Meta pelo Hub
-- Pode ser rodado mais de uma vez.

create table if not exists hype_meta_config (
  user_id uuid primary key references auth.users(id) on delete cascade,
  app_secret text not null default '',
  pente_fino_ativo boolean not null default true,
  pente_fino_grupo text not null default '120363425267700891@g.us', -- 🤖Alertas | Tráfico Insight Hub
  pente_fino_pessoal boolean not null default true,
  saldo_minimo numeric not null default 50,
  saldo_dias numeric not null default 3,
  gasto_alerta numeric not null default 10,
  pente_fino_dia date,                -- último dia enviado (trava pra não mandar duas vezes)
  pente_fino_resultado text,          -- como foi o último envio
  updated_at timestamptz not null default now()
);

create table if not exists hype_meta_contas (
  user_id uuid not null references auth.users(id) on delete cascade,
  conta_id text not null,             -- só os números (sem act_)
  resultado text not null default '', -- a qual resultado a meta se aplica (vazio = o principal da conta)
  toleravel numeric,                  -- vazio = CPA ideal + 20%
  gasto_minimo numeric,               -- quanto o anúncio precisa gastar antes de decidir (vazio = 2x o tolerável)
  limite_custo numeric not null default 30, -- auditoria: custo por resultado em 7 dias
  ig_id text not null default '',
  ig_usuario text not null default '',
  destino_relatorio text not null default '', -- grupo (…@g.us) ou número do cliente
  destino_nome text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, conta_id)
);

create table if not exists hype_ig_historico (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ig_id text not null,
  usuario text not null default '',
  seguidores int,
  seguindo int,
  posts int,
  periodo_dias int not null default 28,
  alcance int,
  visitas_perfil int,
  contas_engajadas int,
  interacoes int,
  nota text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, ig_id, created_at)
);
create index if not exists hype_ig_historico_idx on hype_ig_historico (user_id, ig_id, created_at desc);

create table if not exists hype_meta_acoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conta_id text not null default '',
  acao text not null,
  objeto_id text not null default '',
  resumo text not null default '',
  detalhes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists hype_meta_acoes_idx on hype_meta_acoes (user_id, conta_id, created_at desc);

alter table hype_meta_config enable row level security;
alter table hype_meta_contas enable row level security;
alter table hype_ig_historico enable row level security;
alter table hype_meta_acoes enable row level security;

drop policy if exists "hype_meta_config_own" on hype_meta_config;
create policy "hype_meta_config_own" on hype_meta_config for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "hype_meta_contas_own" on hype_meta_contas;
create policy "hype_meta_contas_own" on hype_meta_contas for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "hype_ig_historico_own" on hype_ig_historico;
create policy "hype_ig_historico_own" on hype_ig_historico for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "hype_meta_acoes_own" on hype_meta_acoes;
create policy "hype_meta_acoes_own" on hype_meta_acoes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- O que já existia no meta_anderson: metas da Neuvira e o retrato da Bella Unhas antes do tráfego.
-- Usa o login master (dono da HYPE). Não sobrescreve nada que você já tenha preenchido.
insert into hype_meta_config (user_id)
select user_id from hub_members where role = 'master' limit 1
on conflict (user_id) do nothing;

insert into hype_contas_ads (user_id, plataforma, conta_id, nome, cliente, cpa_meta)
select user_id, 'meta', '4947454222244702', 'Neuvira Silva (BR)', 'Neuvira', 0.50 from hub_members where role = 'master' limit 1
on conflict (user_id, plataforma, conta_id) do update set cpa_meta = coalesce(hype_contas_ads.cpa_meta, 0.50);

insert into hype_meta_contas (user_id, conta_id, resultado, toleravel, gasto_minimo)
select user_id, '4947454222244702', 'visitas ao perfil', 0.80, 12 from hub_members where role = 'master' limit 1
on conflict (user_id, conta_id) do nothing;

insert into hype_ig_historico (user_id, ig_id, usuario, seguidores, seguindo, posts, periodo_dias, alcance, visitas_perfil, contas_engajadas, interacoes, nota, created_at)
select user_id, '17841477452182403', 'bellaunhasexpress', 1863, 598, 102, 28, 72, 122, 0, 0, 'antes do tráfego', '2026-12-17T20:50:53-03:00' from hub_members where role = 'master' limit 1
on conflict (user_id, ig_id, created_at) do nothing;
