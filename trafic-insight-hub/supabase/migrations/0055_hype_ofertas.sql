-- Etapa 374: HYPE — página de oferta, downsell Essencial no dia 5, prévia que expira, entrega expressa.
-- Pode ser rodado mais de uma vez.

alter table hype_config add column if not exists whatsapp_hype text not null default '';  -- número da HYPE nos botões da oferta
alter table hype_config alter column ativacao_valor set default 97;                       -- agora = entrega expressa (2h)
update hype_config set ativacao_valor = 97 where ativacao_valor = 200;

alter table hype_empresas add column if not exists previa_expirada boolean not null default false;
