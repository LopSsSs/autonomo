-- 0031 · Cierre manual de campañas para archivarlas en «Campañas cerradas» sin borrar el historial.
-- Cuando una campaña termina (o se detiene), la persona puede pulsar «Cerrar campaña» para moverla al histórico
-- y dejar despejada la vista de «Campaña activa».

alter table public.campanas
  add column if not exists cerrada_at timestamptz;

create index if not exists campanas_cerrada_idx
  on public.campanas(empresa_id, cerrada_at)
  where cerrada_at is not null;
