-- Dez/2026 (19/12): contatos (nome de cada pessoa dos grupos) + resumo semanal da conversa de cada cliente.
--  • wa_contatos: 1 linha por número. O nome vem do WhatsApp quando parece nome de gente (automático, a cada mensagem)
--    ou da conversa (o resumo de domingo descobre "Bom dia, Mari" → esse número é a Mari). Nome da conversa ou digitado
--    à mão nunca é trocado pelo do WhatsApp.
--  • wa_resumos: o resumo de cada cliente por semana — sem prazo pra apagar.
--  • account_bindings: "Como chamar" e "Nota" da ficha (valem mais que tudo no relatório).
-- Pode ser rodado mais de uma vez.

alter table account_bindings add column if not exists como_chamar text;
alter table account_bindings add column if not exists nota_relacionamento text;

create table if not exists wa_contatos (
  user_id uuid not null references auth.users(id) on delete cascade,
  numero text not null,                     -- wa_norm do remetente (só dígitos, sem o 9 extra)
  nome text,                                -- primeiro nome que vale (null = sem nome confiável)
  nome_whatsapp text,                       -- como aparece no WhatsApp
  origem text not null default 'whatsapp',  -- whatsapp | conversa | manual
  grupos text[] not null default '{}',
  atualizado_em timestamptz not null default now(),
  primary key (user_id, numero)
);
alter table wa_contatos enable row level security;
drop policy if exists "owner_all_wa_contatos" on wa_contatos;
create policy "owner_all_wa_contatos" on wa_contatos for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists wa_resumos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ad_account_id text,
  chat_jid text not null,
  semana date not null,                     -- segunda-feira da semana resumida
  resumo text not null,
  pessoas jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (user_id, chat_jid, semana)
);
alter table wa_resumos enable row level security;
drop policy if exists "owner_all_wa_resumos" on wa_resumos;
create policy "owner_all_wa_resumos" on wa_resumos for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Nome do WhatsApp → primeiro nome, só se parecer nome de gente. "~Luciana Machuca" → Luciana; "A N D R E S S A ✨" →
-- Andressa; número, emoji, "IVS", "Loja", "Instituto…", usuário tipo "julibaleeiro07" → null.
create or replace function wa_nome_pessoa(n text) returns text language plpgsql immutable as $$
declare
  s text := trim(coalesce(n, ''));
  p text;
begin
  if s = '' or s ~ '[0-9]' or s !~ '[A-ZÀ-Ý]' then return null; end if;          -- tem número ou não tem maiúscula (usuário)
  s := regexp_replace(s, '[^A-Za-zÀ-ÿ'' .-]', ' ', 'g');                          -- tira emoji e símbolos
  s := trim(regexp_replace(s, '\s+', ' ', 'g'));
  if s ~ '^([A-Za-zÀ-ÿ] )+[A-Za-zÀ-ÿ]$' then s := replace(s, ' ', ''); end if;     -- "A N D R E S S A" → "ANDRESSA"
  p := split_part(s, ' ', 1);
  if lower(p) in ('dr', 'dra', 'dr.', 'dra.', 'sr', 'sra', 'seu', 'dona') then p := split_part(s, ' ', 2); end if;
  if p !~ '^[A-Za-zÀ-ÿ]{3,}$' then return null; end if;
  if lower(p) in ('ivs', 'ivis', 'ívis', 'instituto', 'otica', 'ótica', 'oticas', 'óticas', 'loja', 'lojas', 'atendimento',
                  'gerente', 'financeiro', 'comercial', 'vendas', 'suporte', 'adm', 'administrativo', 'recepcao', 'recepção',
                  'deus', 'mae', 'mãe', 'pai', 'filho', 'filha', 'the', 'consultorio', 'consultório', 'clinica', 'clínica',
                  'marketing', 'grupo', 'equipe', 'time', 'setor', 'contato', 'capitao', 'capitão', 'speed', 'visao', 'visão')
  then return null; end if;
  return initcap(lower(p));
end $$;

-- A cada mensagem nova: atualiza o contato (nome do WhatsApp só entra se o nome não veio da conversa/manual).
create or replace function wa_atualizar_contato() returns trigger language plpgsql as $$
begin
  if coalesce(new.from_me, false) or coalesce(new.sender, '') = '' then return new; end if;
  insert into wa_contatos (user_id, numero, nome, nome_whatsapp, origem, grupos)
  values (new.user_id, wa_norm(new.sender), wa_nome_pessoa(new.sender_name), nullif(new.sender_name, ''), 'whatsapp',
          case when new.is_group then array[new.chat_jid] else '{}' end)
  on conflict (user_id, numero) do update set
    nome_whatsapp = coalesce(excluded.nome_whatsapp, wa_contatos.nome_whatsapp),
    nome = case when wa_contatos.origem in ('conversa', 'manual') then wa_contatos.nome else coalesce(excluded.nome, wa_contatos.nome) end,
    grupos = (select array(select distinct unnest(wa_contatos.grupos || excluded.grupos))),
    atualizado_em = now();
  return new;
end $$;

drop trigger if exists wa_messages_contato on wa_messages;
create trigger wa_messages_contato after insert on wa_messages for each row execute function wa_atualizar_contato();

-- Preenche os contatos com as mensagens que já estão guardadas
insert into wa_contatos (user_id, numero, nome, nome_whatsapp, origem, grupos)
select user_id, wa_norm(sender),
       wa_nome_pessoa((array_agg(sender_name order by ts desc) filter (where sender_name <> ''))[1]),
       (array_agg(sender_name order by ts desc) filter (where sender_name <> ''))[1],
       'whatsapp',
       array_agg(distinct chat_jid) filter (where is_group)
from wa_messages
where not from_me and coalesce(sender, '') <> ''
group by user_id, wa_norm(sender)
on conflict (user_id, numero) do nothing;

-- Domingo (n8n): a conversa da semana de cada grupo de cliente, pronta pra IA (no máximo ~4.500 letras, as mais recentes).
create or replace function wa_semana_grupos(p_user uuid) returns table (
  chat_jid text, ad_account_id text, cliente text, como_chamar text, nota text, texto text
) language sql stable as $$
  with grupos as (
    select b.wa_group_id as jid, b.ad_account_id, b.client_name, b.como_chamar, b.nota_relacionamento
    from account_bindings b
    where b.user_id = p_user and b.wa_group_id is not null and coalesce(b.archived, false) = false
  ),
  msgs as (
    select m.chat_jid, m.ts,
      '[' || to_char(m.ts at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || '] ' ||
      case when m.from_api then 'AUTOMAÇÃO'
           when m.da_equipe or m.from_me then 'EQUIPE ' || coalesce(nullif(c.nome, ''), nullif(m.sender_name, ''), '')
           else 'CLIENTE ' || wa_norm(m.sender) || coalesce(' ' || nullif(c.nome, ''), ' (' || nullif(m.sender_name, '') || ')', '') end ||
      ': ' || left(regexp_replace(m.body, '\s+', ' ', 'g'), 300) as linha
    from wa_messages m
    join grupos g on g.jid = m.chat_jid
    left join wa_contatos c on c.user_id = m.user_id and c.numero = wa_norm(m.sender)
    where m.user_id = p_user and m.ts >= now() - interval '7 days'
      and m.msg_type !~* '(sticker|reaction)' and not m.from_api
  ),
  cortado as (
    select *, sum(length(linha) + 1) over (partition by chat_jid order by ts desc) as acumulado from msgs
  )
  select g.jid, g.ad_account_id, g.client_name, g.como_chamar, g.nota_relacionamento,
         string_agg(c.linha, E'\n' order by c.ts) as texto
  from grupos g
  join cortado c on c.chat_jid = g.jid and c.acumulado <= 4500
  group by g.jid, g.ad_account_id, g.client_name, g.como_chamar, g.nota_relacionamento
$$;

-- Domingo (n8n): guarda o resumo e os nomes que a IA descobriu na conversa.
create or replace function wa_salvar_resumo(p_user uuid, p_jid text, p_account text, p_resumo text, p_pessoas jsonb)
returns void language plpgsql as $$
declare
  v_semana date := date_trunc('week', (now() at time zone 'America/Sao_Paulo'))::date;
  p jsonb;
begin
  if coalesce(trim(p_resumo), '') = '' then return; end if;
  insert into wa_resumos (user_id, ad_account_id, chat_jid, semana, resumo, pessoas)
  values (p_user, p_account, p_jid, v_semana, p_resumo, coalesce(p_pessoas, '[]'))
  on conflict (user_id, chat_jid, semana) do update set resumo = excluded.resumo, pessoas = excluded.pessoas, created_at = now();

  for p in select * from jsonb_array_elements(coalesce(p_pessoas, '[]')) loop
    if coalesce(p->>'numero', '') ~ '[0-9]{8,}' and coalesce(p->>'nome', '') ~ '^[A-Za-zÀ-ÿ]{3,}$' then
      insert into wa_contatos (user_id, numero, nome, origem, grupos)
      values (p_user, wa_norm(p->>'numero'), initcap(lower(p->>'nome')), 'conversa', array[p_jid])
      on conflict (user_id, numero) do update set
        nome = case when wa_contatos.origem = 'manual' then wa_contatos.nome else excluded.nome end,
        origem = case when wa_contatos.origem = 'manual' then 'manual' else 'conversa' end,
        atualizado_em = now();
    end if;
  end loop;
end $$;
