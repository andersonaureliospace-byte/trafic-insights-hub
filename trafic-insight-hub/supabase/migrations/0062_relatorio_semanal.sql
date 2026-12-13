-- Dez/2026: Relatório semanal (feedback de segunda) — histórico dos feedbacks.
--   ia_texto = o texto exatamente como a IA gerou (o "resumo" passa a ser o que foi editado/enviado)
--   dados    = números da semana, ações do gestor encontradas no histórico da Meta e o contexto usado
-- Com isso dá pra comparar, semana a semana, o que a IA escreveu com o que foi enviado e ajustar as regras.
alter table client_feedbacks add column if not exists ia_texto text;
alter table client_feedbacks add column if not exists dados jsonb;

create index if not exists client_feedbacks_user_titulo on client_feedbacks (user_id, titulo);
