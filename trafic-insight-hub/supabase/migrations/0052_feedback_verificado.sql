-- Etapa 358: feedback programado VERIFICADO (aprovado) na aba Feedback. Sem marcação = pré-aprovado (ex.: Rotina da manhã).
-- Pode ser rodado mais de uma vez.
alter table client_feedbacks add column if not exists verified_at timestamptz;
alter table client_feedbacks add column if not exists verified_by text;
