-- Dez/2026: Solicitação pelo grupo do cliente ("Vou solicitar ao designer").
--   contexto       = a mensagem respondida (pedido do cliente) + a frase
--   solicitado_por = quem escreveu a frase (você ou o gestor)
--   origem_msg_id  = id da mensagem no WhatsApp (não cria duas vezes a mesma)
alter table estr_solicitacoes add column if not exists contexto text;
alter table estr_solicitacoes add column if not exists solicitado_por text;
alter table estr_solicitacoes add column if not exists origem_msg_id text;
create index if not exists estr_solicitacoes_origem on estr_solicitacoes (user_id, origem_msg_id);
