-- Dez/2026 (19/12): "Cliente sem resposta" — usado pela automação do n8n "Trafic Insight Hub - Cliente sem resposta".
-- Regras (sem IA): só grupos de cliente ligados no Hub, só mensagens de HOJE, só as 20 últimas de cada grupo, mensagem do
-- cliente com mais de p_prazo minutos, sem resposta de verdade da equipe depois (resposta que não é só "vou ver"/"ok",
-- ou marcação de alguém com @). "ok/obrigado/top/emoji/figurinha" não contam. Com palavra-chave de problema → avisa
-- direto; sem palavra-chave → vai pra IA decidir se é urgente. Cada mensagem é conferida uma vez só (wa_avisos).
-- Pode ser rodado mais de uma vez.

create table if not exists wa_avisos (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id text not null,
  status text not null,               -- avisado | ia_nao
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
alter table wa_avisos enable row level security;
drop policy if exists "owner_all_wa_avisos" on wa_avisos;
create policy "owner_all_wa_avisos" on wa_avisos for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- texto sem acento e minúsculo
create or replace function wa_txt(t text) returns text language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
$$;

create or replace function wa_sem_resposta_candidatos(p_user uuid, p_prazo int default 30) returns json
language sql stable as $$
  with grupos as (
    select wa_group_id as jid, client_name, responsible
    from account_bindings
    where user_id = p_user and wa_group_id is not null and coalesce(archived, false) = false
  ),
  hoje as (
    select m.*, g.client_name, g.responsible, wa_txt(m.body) as n,
           row_number() over (partition by m.chat_jid order by m.ts desc) as rn
    from wa_messages m
    join grupos g on g.jid = m.chat_jid
    where m.user_id = p_user
      and (m.ts at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
  ),
  ult as (select * from hoje where rn <= 20),
  cli as (
    select u.*
    from ult u
    where not u.da_equipe and not u.from_api and not u.from_me
      and u.ts <= now() - make_interval(mins => p_prazo)
      and not exists (select 1 from wa_avisos a where a.user_id = p_user and a.message_id = u.message_id)
      -- encerramentos e mídia sem texto não contam
      and u.msg_type !~* '(sticker|reaction)'
      and u.body not in ('Figurinha', '📷 Imagem', '🎥 Vídeo', '📄 Documento')
      and u.n ~ '[a-z0-9]'
      -- relatório diário que o cliente manda ("Leads: 16", "18/12 Leads: 5 ...") é informação, não pedido
      and u.n !~ 'leads?\s*:\s*\d'
      and u.n !~ '^\W*(ok+|okay|obrigad[oa]s?|obg|valeu|vlw|top+|show|perfeito|beleza|blz|de acordo|certo|combinado|otimo|massa|boa|sim|entendi|ta bom|ta otimo|maravilha|amem|amen|k{3,}|rs+|bom dia|boa tarde|boa noite|tudo bem|tudo certo|ate mais)\W*$'
      -- sem resposta de verdade da equipe depois
      and not exists (
        select 1 from ult t
        where t.chat_jid = u.chat_jid and t.ts > u.ts and (t.da_equipe or t.from_me) and not t.from_api
          and (
            t.body ~ '@[0-9]{6,}'
            or (t.n ~ '[a-z0-9]' and length(t.n) > 3
                and t.n !~ '^\W*(vou ver|vou verificar|vou checar|vou olhar|ja vejo|ja verifico|ja olho|ok+|okay|certo|beleza|blz|um momento|so um momento|ja ja|jaja)\W*$')
            or t.has_media
          )
      )
  ),
  marcado as (
    select c.*,
      (c.body = '🎤 Áudio' or c.n ~ '(anuncio|campanha|parou|pausad|nao esta rodando|nao ta rodando|reprovad|bloquead|lead|conversa|mensage|nao chega|nao caiu|ninguem chamou|sem cliente|sem movimento|whatsapp|numero errado|saldo|pagamento|boleto|cobranca|cartao|urgente|socorro|problema|erro)') as chave
    from cli c
  ),
  item as (
    select chave, json_build_object(
      'id', message_id,
      'cliente', client_name,
      'texto', left(body, 300)
    ) as j
    from marcado
  )
  select json_build_object(
    'avisar', coalesce((select json_agg(j) from item where chave), '[]'::json),
    'ia', coalesce((select json_agg(j) from item where not chave), '[]'::json)
  )
$$;

create or replace function wa_sem_resposta_fechar(p_user uuid, p_avisar text[], p_ia text[], p_urgentes text[]) returns json
language plpgsql as $$
declare
  v_ids text[] := coalesce(p_avisar, '{}') || coalesce(p_urgentes, '{}');
  v_txt text;
  v_num text;
begin
  insert into wa_avisos (user_id, message_id, status)
  select p_user, x, 'avisado' from unnest(v_ids) x
  on conflict do nothing;
  insert into wa_avisos (user_id, message_id, status)
  select p_user, x, 'ia_nao' from unnest(coalesce(p_ia, '{}')) x
  on conflict do nothing;

  select string_agg(bloco, E'\n\n' order by primeira) into v_txt
  from (
    select min(m.ts) as primeira,
      '*' || coalesce(b.client_name, m.chat_name, '') || '*' || coalesce(' (' || nullif(b.responsible, '') || ')', '') || E'\n' ||
      string_agg(
        coalesce(nullif(m.sender_name, ''), 'Cliente') || ' (' || to_char(m.ts at time zone 'America/Sao_Paulo', 'HH24:MI') || ', há ' ||
        case when extract(epoch from now() - m.ts) < 3600 then floor(extract(epoch from now() - m.ts) / 60)::int || ' min'
             else floor(extract(epoch from now() - m.ts) / 3600)::int || 'h' || lpad((floor(extract(epoch from now() - m.ts) / 60)::int % 60)::text, 2, '0') end ||
        '): "' || left(m.body, 200) || '"',
        E'\n' order by m.ts
      ) as bloco
    from wa_messages m
    left join account_bindings b on b.user_id = p_user and b.wa_group_id = m.chat_jid
    where m.user_id = p_user and m.message_id = any(v_ids)
    group by m.chat_jid, b.client_name, m.chat_name, b.responsible
  ) s;

  select coalesce(
    nullif(regexp_replace(coalesce((select pref_value->>'myWhatsapp' from user_ui_prefs where user_id = p_user and pref_key = 'estr_auditorias'), ''), '\D', '', 'g'), ''),
    (select regexp_replace(g->>'whatsapp', '\D', '', 'g') from user_ui_prefs p, json_array_elements(p.pref_value::json) g
      where p.user_id = p_user and p.pref_key = 'gestores' and lower(g->>'name') = 'anderson' limit 1)
  ) into v_num;
  if v_num is not null and v_num !~ '^55' then v_num := '55' || v_num; end if;

  return json_build_object(
    'numero', v_num,
    'texto', case when v_txt is null then '' else E'⏳ *Cliente sem resposta*\n\n' || v_txt end
  );
end $$;

-- João Victor também usa o número 11 99276-7413 nos grupos dos clientes (é da equipe)
insert into wa_equipe (user_id, numero, nome, papel) values
  ('c44c3078-5715-4447-a7b5-868a5ab18b96', '5511992767413', 'João Victor', 'equipe (áudio não transcreve)')
on conflict (user_id, numero) do update set nome = excluded.nome, papel = excluded.papel;

-- refaz a marca de equipe das mensagens já guardadas (quem entrou na equipe depois)
update wa_messages m set da_equipe = true
where not m.da_equipe and exists (
  select 1 from wa_equipe e where e.user_id = m.user_id and wa_norm(e.numero) = wa_norm(m.sender)
);
