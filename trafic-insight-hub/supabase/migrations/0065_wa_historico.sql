-- Dez/2026 (18/12): histórico do WhatsApp guardado pelo n8n ("Trafic Insight Hub - Histórico do WhatsApp").
-- O n8n grava direto em wa_messages (sem passar pela Vercel). Equipe = você + quem está no grupo ÓTICAS - SPEED +
-- quem for cadastrado à mão em wa_equipe. Cada mensagem já entra marcada com da_equipe (true/false).
-- Pode ser rodado mais de uma vez.

alter table wa_messages add column if not exists chat_name text;
alter table wa_messages add column if not exists is_group boolean not null default false;
alter table wa_messages add column if not exists from_api boolean not null default false;
alter table wa_messages add column if not exists da_equipe boolean not null default false;
create index if not exists wa_messages_ts on wa_messages (ts);

create table if not exists wa_equipe (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  numero text not null,             -- só dígitos, com 55 (ou o LID do WhatsApp, quando o número não vem)
  nome text,
  papel text,                        -- ex.: gestor, designer, designer de vídeo
  origem text not null default 'manual', -- manual | grupo_oticas_speed
  created_at timestamptz not null default now(),
  unique (user_id, numero)
);
alter table wa_equipe enable row level security;
drop policy if exists "owner_all_wa_equipe" on wa_equipe;
create policy "owner_all_wa_equipe" on wa_equipe for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Número do Brasil com ou sem o 9 extra vira o mesmo (55 + DDD + 8 dígitos).
create or replace function wa_norm(n text) returns text language sql immutable as $$
  select case
    when d like '55%' and length(d) = 13 then substr(d, 1, 4) || substr(d, 6)
    else d end
  from (select regexp_replace(split_part(coalesce(n, ''), '@', 1), '\D', '', 'g') as d) x
$$;

create or replace function wa_marcar_equipe() returns trigger language plpgsql as $$
begin
  new.da_equipe := coalesce(new.from_me, false) or exists (
    select 1 from wa_equipe e where e.user_id = new.user_id and wa_norm(e.numero) = wa_norm(new.sender)
  );
  return new;
end $$;

drop trigger if exists wa_messages_equipe on wa_messages;
create trigger wa_messages_equipe before insert on wa_messages for each row execute function wa_marcar_equipe();

-- Equipe de fora do grupo ÓTICAS - SPEED
insert into wa_equipe (user_id, numero, nome, papel) values
  ('c44c3078-5715-4447-a7b5-868a5ab18b96', '5581994904869', 'Matheus', 'designer particular'),
  ('c44c3078-5715-4447-a7b5-868a5ab18b96', '5519993400566', null, 'designer de vídeo (Speed)')
on conflict (user_id, numero) do update set nome = coalesce(excluded.nome, wa_equipe.nome), papel = excluded.papel;
