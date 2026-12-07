-- Dez/2026: aba Conversão (faturamento do ssOtica x conversas do Meta). Pode ser rodado mais de uma vez.
-- Sem policy de propósito: só o servidor do Hub lê e grava (o navegador nunca enxerga o token).

-- Conexão de cada loja. O token fica criptografado (a chave não está no banco).
create table if not exists ssotica_lojas (
  user_id uuid not null references auth.users(id) on delete cascade,
  ad_account_id text not null,      -- conta de anúncio do cliente, sem "act_"
  loja text not null,               -- CNPJ ou Código da Licença
  token_enc text not null,          -- token criptografado
  token_fim text not null,          -- 4 últimos caracteres, só pra conferência na tela
  last_sync_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (user_id, ad_account_id)
);
alter table ssotica_lojas enable row level security;

-- Totais por loja e mês. Só somas: nenhum dado de cliente final (nome, CPF, telefone, receita) é guardado.
create table if not exists ssotica_mes (
  user_id uuid not null references auth.users(id) on delete cascade,
  ad_account_id text not null,
  mes text not null,                -- AAAA-MM
  ate date not null,                -- último dia incluído
  vendas integer not null default 0,
  faturamento numeric not null default 0,
  origens jsonb not null default '[]'::jsonb, -- [{ "o": ["INSTAGRAM"], "n": 10, "v": 5000 }]
  leads numeric,                    -- conversas do Meta (null = a Meta não respondeu)
  investimento numeric,
  updated_at timestamptz not null default now(),
  primary key (user_id, ad_account_id, mes)
);
alter table ssotica_mes enable row level security;
