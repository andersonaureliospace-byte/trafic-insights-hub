-- Etapa 370: HYPE — prospecção no Google Maps (área só do master).
--   hype_config        = link da página de oferta + mensagem de abordagem
--   hype_modelos       = um HTML por nicho (feito no ChatGPT, com marcadores {{nome}}, {{formulario}}…)
--   hype_empresas      = empresas achadas na busca + status do funil + dados da prévia (/p/:slug)
--   hype_buscas        = histórico das buscas (quantas achou, novas, qualificadas)
--   hype_previa_leads  = formulários enviados pelas prévias (o lead "que podia ser do cliente")
-- Pode ser rodado mais de uma vez.

create table if not exists hype_config (
  user_id uuid primary key references auth.users(id) on delete cascade,
  oferta_url text not null default '',
  mensagem_abordagem text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists hype_modelos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nicho text not null,
  html text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, nicho)
);

create table if not exists hype_buscas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nicho text not null,
  cidade text not null,
  encontradas int not null default 0,
  novas int not null default 0,
  qualificadas int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists hype_buscas_user_idx on hype_buscas (user_id, created_at desc);

create table if not exists hype_empresas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id text not null,
  nicho text not null,
  cidade text not null,
  nome text not null,
  endereco text,
  telefone text,
  telefone_intl text,
  nota numeric,
  total_avaliacoes int not null default 0,
  site text,
  maps_url text,
  horario jsonb not null default '[]'::jsonb,
  fotos jsonb not null default '[]'::jsonb,       -- nomes das fotos no Google (places/…/photos/…)
  avaliacoes jsonb not null default '[]'::jsonb,  -- [{ autor, nota, texto, quando }]
  qualificada boolean not null default false,     -- sem site + com telefone + nota/avaliações acima do mínimo da busca
  status text not null default 'encontrado'
    check (status in ('encontrado', 'abordado', 'respondeu', 'negociando', 'fechado', 'perdido')),
  slug text not null unique,
  html_proprio text,                               -- HTML só desta empresa (substitui o modelo do nicho)
  visualizacoes int not null default 0,
  ultima_visualizacao timestamptz,
  abordado_em timestamptz,
  notas text not null default '',
  atualizado_google_em timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, place_id)
);
create index if not exists hype_empresas_user_idx on hype_empresas (user_id, status);
create index if not exists hype_empresas_nicho_idx on hype_empresas (user_id, nicho, cidade);

create table if not exists hype_previa_leads (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references hype_empresas(id) on delete cascade,
  nome text not null,
  telefone text not null,
  mensagem text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists hype_previa_leads_empresa_idx on hype_previa_leads (empresa_id);

alter table hype_config enable row level security;
alter table hype_modelos enable row level security;
alter table hype_buscas enable row level security;
alter table hype_empresas enable row level security;
alter table hype_previa_leads enable row level security;

drop policy if exists "hype_config_own" on hype_config;
create policy "hype_config_own" on hype_config for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "hype_modelos_own" on hype_modelos;
create policy "hype_modelos_own" on hype_modelos for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "hype_buscas_own" on hype_buscas;
create policy "hype_buscas_own" on hype_buscas for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "hype_empresas_own" on hype_empresas;
create policy "hype_empresas_own" on hype_empresas for all using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Leads da prévia: o dono lê; quem grava é a rota pública (chave do servidor).
drop policy if exists "hype_previa_leads_own" on hype_previa_leads;
create policy "hype_previa_leads_own" on hype_previa_leads for select
  using (exists (select 1 from hype_empresas e where e.id = empresa_id and e.user_id = auth.uid()));
