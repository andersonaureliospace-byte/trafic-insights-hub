-- Etapa 377: Solicitações dos clientes (arte, vídeo, copy) e Lembretes, no Hub estratégico.
-- Pode ser rodado mais de uma vez.

create table if not exists estr_solicitacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ad_account_id text,                       -- conta do cliente (sem "act_"); pode ficar vazio
  client_name text not null,
  tipo text not null check (tipo in ('arte', 'video', 'copy')),
  etapa text not null default 'pendente' check (etapa in ('pendente', 'aguardando', 'enviado')),
  etapa_at timestamptz not null default now(),   -- quando entrou na etapa atual (base dos avisos de 24h / 3 dias)
  created_at timestamptz not null default now()
);
create index if not exists estr_solicitacoes_user_idx on estr_solicitacoes (user_id, etapa, created_at desc);

alter table estr_solicitacoes enable row level security;
drop policy if exists "estr_solicitacoes_own" on estr_solicitacoes;
create policy "estr_solicitacoes_own" on estr_solicitacoes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists estr_lembretes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ad_account_id text,
  client_name text not null,
  observacao text not null,
  data_prevista date not null,
  concluido boolean not null default false,
  concluido_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists estr_lembretes_user_idx on estr_lembretes (user_id, concluido, data_prevista);

alter table estr_lembretes enable row level security;
drop policy if exists "estr_lembretes_own" on estr_lembretes;
create policy "estr_lembretes_own" on estr_lembretes for all using (user_id = auth.uid()) with check (user_id = auth.uid());
