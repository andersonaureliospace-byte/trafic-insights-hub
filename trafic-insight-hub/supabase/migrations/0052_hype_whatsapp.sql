-- Etapa 371: HYPE — abordagem automática pelo WhatsApp da prospecção (Uazapi), follow-ups e IA de dúvidas.
-- Pode ser rodado mais de uma vez.

alter table hype_config add column if not exists uazapi_url text not null default '';
alter table hype_config add column if not exists uazapi_token text not null default '';
alter table hype_config add column if not exists meu_whatsapp text not null default '';   -- avisos "precisa de você"
alter table hype_config add column if not exists limite_diario int not null default 30;
alter table hype_config add column if not exists pausado boolean not null default false;
alter table hype_config add column if not exists followup_1 text not null default '';
alter table hype_config add column if not exists followup_2 text not null default '';
alter table hype_config add column if not exists ia_ativa boolean not null default true;
alter table hype_config add column if not exists ia_base text not null default '';
alter table hype_config add column if not exists proximo_envio_em timestamptz;

alter table hype_empresas add column if not exists wa text;                    -- número usado no WhatsApp (55 + DDD + número)
alter table hype_empresas add column if not exists na_fila boolean not null default false;
alter table hype_empresas add column if not exists enfileirado_em timestamptz;
alter table hype_empresas add column if not exists followups int not null default 0;
alter table hype_empresas add column if not exists ultimo_envio_em timestamptz;
alter table hype_empresas add column if not exists respondeu_em timestamptz;
alter table hype_empresas add column if not exists ia_ativa boolean not null default true;
alter table hype_empresas add column if not exists precisa_humano boolean not null default false;
alter table hype_empresas add column if not exists motivo_humano text;
alter table hype_empresas add column if not exists nao_perturbe boolean not null default false;
alter table hype_empresas add column if not exists falhas int not null default 0;
alter table hype_empresas add column if not exists ultimo_erro text;
create index if not exists hype_empresas_fila_idx on hype_empresas (user_id, na_fila, enfileirado_em);

create table if not exists hype_mensagens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references hype_empresas(id) on delete cascade,
  autor text not null check (autor in ('lead', 'ia', 'eu', 'sistema')),
  tipo text not null default 'texto',  -- abordagem | followup1 | followup2 | ia | manual | recebida
  texto text not null,
  created_at timestamptz not null default now()
);
create index if not exists hype_mensagens_empresa_idx on hype_mensagens (empresa_id, created_at);

alter table hype_mensagens enable row level security;
drop policy if exists "hype_mensagens_own" on hype_mensagens;
create policy "hype_mensagens_own" on hype_mensagens for select
  using (exists (select 1 from hype_empresas e where e.id = empresa_id and e.user_id = auth.uid()));
