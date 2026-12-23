-- Dez/2026 (23/12): Adesão das ofertas do mês. Uma campanha por mês (as promoções, a mensagem e o prazo do aviso) e uma
-- linha por conta com o que o cliente respondeu. Mês novo = campanha nova; os meses anteriores continuam guardados.
-- Quem lê a resposta dos grupos e avisa quem não respondeu é o Hub (hook adesao-tick, na batida de 15 min das Auditorias).
-- Pode ser rodado mais de uma vez.

create table if not exists ofertas_campanhas (
  user_id uuid not null references auth.users(id) on delete cascade,
  mes date not null,                          -- dia 1 do mês da campanha
  promos jsonb not null default '[]',         -- [{ id, nome, detalhe }]
  mensagem text not null default '',
  anexos jsonb not null default '[]',
  avisar_horas int not null default 24,       -- sem resposta depois de X horas → avisa o estrategista (0 = não avisa)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, mes)
);
alter table ofertas_campanhas enable row level security;
drop policy if exists "owner_all_ofertas_campanhas" on ofertas_campanhas;
create policy "owner_all_ofertas_campanhas" on ofertas_campanhas for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists ofertas_adesao (
  user_id uuid not null,
  mes date not null,
  ad_account_id text not null,                -- sem "act_"
  cliente text not null default '',
  group_id text,
  disparo_id uuid,
  enviado_em timestamptz,
  envio_erro text,
  situacao text not null default 'aguardando' check (situacao in ('aguardando', 'conferir', 'respondeu')),
  escolhas jsonb not null default '{}',       -- { id da promo: sim | adaptada | nao }
  outras text,                                -- outras campanhas pedidas
  prazos text,
  observacao text,                            -- a frase do cliente
  respondeu_em timestamptz,
  respondeu_por text,
  manual boolean not null default false,      -- marcado por alguém: a IA não mexe mais
  marcado_por text,
  lido_ate timestamptz,                       -- até onde a IA já leu o grupo
  lembrete_em timestamptz,
  avisado_em timestamptz,
  avisos int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, mes, ad_account_id),
  foreign key (user_id, mes) references ofertas_campanhas (user_id, mes) on delete cascade
);
create index if not exists ofertas_adesao_grupo on ofertas_adesao (user_id, mes, group_id);
alter table ofertas_adesao enable row level security;
drop policy if exists "owner_all_ofertas_adesao" on ofertas_adesao;
create policy "owner_all_ofertas_adesao" on ofertas_adesao for all using (user_id = auth.uid()) with check (user_id = auth.uid());
