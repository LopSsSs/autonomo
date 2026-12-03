-- 0003: el indicador app.emitiendo dura toda la transacción; se resetea al terminar la emisión.
-- (Aplicada en Supabase como "0004_emision_flag_reset"; 0003_fix_responder_presupuesto está integrada en 0002_fiscal.sql.)
alter function public.emitir_documento(uuid) rename to _emitir_core;
revoke execute on function public._emitir_core(uuid) from public, anon, authenticated;
create or replace function public.emitir_documento(p_doc uuid) returns public.documentos
language plpgsql security definer set search_path = public as $$
declare d public.documentos;
begin
  d := public._emitir_core(p_doc);
  perform set_config('app.emitiendo', 'off', true);
  return d;
end $$;
revoke execute on function public.emitir_documento(uuid) from public, anon;
grant execute on function public.emitir_documento(uuid) to authenticated;
