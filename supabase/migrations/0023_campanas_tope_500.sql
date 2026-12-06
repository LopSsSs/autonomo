-- 0023 · El tope de envíos por hora de una campaña pasa de 200 a 500 (ajustable por campaña, de 1 a 500).
-- No toca datos: las campañas existentes (tope 200) siguen cumpliendo la nueva restricción.
alter table public.campanas drop constraint if exists campanas_tope_hora_check;
alter table public.campanas add constraint campanas_tope_hora_check check (tope_hora between 1 and 500);
alter table public.campanas alter column tope_hora set default 500;
