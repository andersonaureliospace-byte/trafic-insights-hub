-- Etapa 372: HYPE — clientes (quem fechou). Site oficial, CRM do cliente (crm_instances), WhatsApp do cliente (Uazapi),
-- lead chamado na hora, follow-up de 15 min (Completo) e link de avaliação por palavra-chave (24h depois).
-- Pode ser rodado mais de uma vez.

create table if not exists hype_clientes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  empresa_id uuid unique references hype_empresas(id) on delete set null,  -- de onde veio (prospecção)
  nome text not null,
  plano text not null default 'profissional' check (plano in ('essencial', 'profissional', 'completo')),
  status text not null default 'ativacao' check (status in ('ativacao', 'ativo', 'pausado', 'cancelado')),
  dominio text not null default '',
  whatsapp text not null default '',             -- número do cliente (botão e avisos)
  place_id text,
  crm_instance_id uuid references crm_instances(id) on delete set null,
  uazapi_url text not null default '',
  uazapi_token text not null default '',
  palavra_chave text not null default 'Agendamento marcado',
  msg_boas_vindas text not null default '',
  msg_followup text not null default '',
  msg_avaliacao text not null default '',
  mensalidade numeric not null default 0,
  vencimento_dia int not null default 10 check (vencimento_dia between 1 and 28),
  ativado_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists hype_clientes_user_idx on hype_clientes (user_id, status);

alter table hype_clientes enable row level security;
drop policy if exists "hype_clientes_own" on hype_clientes;
create policy "hype_clientes_own" on hype_clientes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Automação dos leads do cliente (no CRM que já existe)
alter table crm_leads add column if not exists wa text;
alter table crm_leads add column if not exists mensagem text;
alter table crm_leads add column if not exists chamado_em timestamptz;           -- primeira mensagem enviada ao lead
alter table crm_leads add column if not exists respondeu_em timestamptz;
alter table crm_leads add column if not exists followup_em timestamptz;          -- follow-up de 15 min enviado
alter table crm_leads add column if not exists avaliacao_agendada_em timestamptz; -- palavra-chave + 24h
alter table crm_leads add column if not exists avaliacao_enviada_em timestamptz;
create index if not exists crm_leads_followup_idx on crm_leads (chamado_em) where respondeu_em is null and followup_em is null;
create index if not exists crm_leads_avaliacao_idx on crm_leads (avaliacao_agendada_em) where avaliacao_enviada_em is null;
