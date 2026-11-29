-- Etapa 378: HYPE — token próprio da Meta (app separado da SPEED). Vazio = usa o token do Hub (SPEED).
alter table hype_config add column if not exists meta_token text not null default '';
