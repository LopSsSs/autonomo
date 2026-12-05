-- 0015 · Marcado diario de facturas vencidas para TODAS las empresas (lo llama /api/cron/vencidas).
-- Autenticación máquina-a-máquina con el token del trabajador ya existente (vf_token_ok: compara su SHA-256
-- con vf_worker), así no hace falta la clave de servicio de Supabase. Mismo criterio que marcar_vencidas(p_empresa):
-- solo facturas/rectificativas en estado «enviada» con vencimiento pasado. No toca importes ni registros VERI*FACTU.
-- APLICADA en remoto el 05-12 con OK de David.
create or replace function public.cron_marcar_vencidas(p_token text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.vf_token_ok(p_token) then raise exception 'No autorizado'; end if;
  update public.documentos set estado = 'vencida'
   where tipo in ('factura','rectificativa') and estado = 'enviada' and emitido_at is not null
     and fecha_vencimiento < current_date;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.cron_marcar_vencidas(text) from public, authenticated;
grant execute on function public.cron_marcar_vencidas(text) to anon;
