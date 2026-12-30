-- Dez/2026 (30/12): Adesão — texto livre no exame (ex.: "grátis na compra dos óculos", "R$ 29,90 só às terças").
-- Pode ser rodado mais de uma vez.
alter table ofertas_adesao add column if not exists exame_texto text;
notify pgrst, 'reload schema';
