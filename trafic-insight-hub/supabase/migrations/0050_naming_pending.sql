-- Etapa 353: auditoria de nomenclatura dos NOVOS (campanha, conjunto e criativo criados depois que a auditoria foi ligada).
-- A rotina do n8n (naming-fix-tick, 06h/09h/12h/15h/17h) grava aqui o que nasceu fora do padrão; o gestor responsável pela
-- conta vê no popup do Hub e aprova a sugestão (o sistema renomeia na Meta). Pode ser rodado mais de uma vez.
create table if not exists naming_pending (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade, -- dono da carteira (estrategista)
  entity text not null check (entity in ('campaign', 'adset', 'ad')),
  entity_id text not null,
  ad_account_id text not null,
  client_name text,
  current_name text not null,
  suggestion text,
  problems jsonb not null default '[]'::jsonb,
  needs_input boolean not null default false, -- sugestão incompleta: precisa ajuste manual no Gerenciador
  entity_created_at timestamptz,
  status text not null default 'pendente' check (status in ('pendente', 'ajustado', 'resolvido')),
  error text,
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, entity_id)
);
create index if not exists naming_pending_open_idx on naming_pending(user_id, status);

alter table naming_pending enable row level security;
drop policy if exists "naming_pending_owner_read" on naming_pending;
create policy "naming_pending_owner_read" on naming_pending for select using (user_id = auth.uid());
-- Escrita só pelo servidor (service role).
