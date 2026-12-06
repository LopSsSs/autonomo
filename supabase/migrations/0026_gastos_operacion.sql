-- Auditoría fiscal 06-12-2026: el motor (303, 349, 347, 390) leía `gastos.operacion` pero la columna no existía,
-- así que ROI e inversión del sujeto pasivo en compras nunca se autorrepercutían. Se añade con valor por defecto 'general'.
alter table public.gastos add column if not exists operacion public.tipo_operacion not null default 'general';
alter table public.gastos drop constraint if exists gastos_operacion_valida;
alter table public.gastos add constraint gastos_operacion_valida
  check (operacion in ('general','intracomunitaria_roi','inversion_sujeto_pasivo'));
