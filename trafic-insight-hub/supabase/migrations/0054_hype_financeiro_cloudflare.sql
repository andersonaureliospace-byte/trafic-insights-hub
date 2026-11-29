-- Etapa 373: HYPE — Financeiro (cobranças pela InfinitePay) e publicação dos sites na Cloudflare.
-- Pode ser rodado mais de uma vez.

alter table hype_config add column if not exists infinitepay_handle text not null default '';  -- InfiniteTag sem o $
alter table hype_config add column if not exists ativacao_valor numeric not null default 200;
alter table hype_config add column if not exists cobranca_dias_antes int not null default 3;
alter table hype_config add column if not exists cobranca_msg text not null default '';
alter table hype_config add column if not exists cf_account_id text not null default '';
alter table hype_config add column if not exists cf_api_token text not null default '';
alter table hype_config add column if not exists cf_kv_id text not null default '';
alter table hype_config add column if not exists cf_worker text not null default 'hype-sites';

alter table hype_clientes add column if not exists publicado_em timestamptz;
alter table hype_clientes add column if not exists publicacao_erro text;

create table if not exists hype_cobrancas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cliente_id uuid not null references hype_clientes(id) on delete cascade,
  tipo text not null default 'mensalidade' check (tipo in ('mensalidade', 'ativacao')),
  referencia text not null,                 -- AAAA-MM (mensalidade) ou 'ativacao'
  valor numeric not null,
  vencimento date not null,
  status text not null default 'pendente' check (status in ('pendente', 'pago', 'cancelado')),
  link_url text,
  enviado_em timestamptz,                   -- link mandado (dias antes do vencimento)
  lembrete_em timestamptz,                  -- lembrete no dia do vencimento
  atraso_em timestamptz,                    -- aviso de atraso (3 dias depois)
  pago_em timestamptz,
  transaction_nsu text,
  invoice_slug text,
  receipt_url text,
  capture_method text,
  created_at timestamptz not null default now(),
  unique (cliente_id, referencia)
);
create index if not exists hype_cobrancas_user_idx on hype_cobrancas (user_id, status, vencimento);

alter table hype_cobrancas enable row level security;
drop policy if exists "hype_cobrancas_own" on hype_cobrancas;
create policy "hype_cobrancas_own" on hype_cobrancas for all using (user_id = auth.uid()) with check (user_id = auth.uid());
