-- Solicitações pelo WhatsApp (grupo GERENCIAMENTO DE TAREFAS, via n8n).
-- Guarda o id da mensagem que a automação mandou no grupo, pra achar a solicitação quando você responde
-- "solicitado" / "finalizado" em cima dela. Pode ser rodado mais de uma vez.

alter table estr_solicitacoes add column if not exists wa_message_id text;
create index if not exists estr_solicitacoes_wa_msg_idx on estr_solicitacoes (wa_message_id) where wa_message_id is not null;
