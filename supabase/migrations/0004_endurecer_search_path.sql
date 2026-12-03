-- 0004: endurecimiento tras el linter de Supabase (aplicada como "0005_endurecer_search_path").
alter function public.trg_audit_log_inmutable() set search_path = public;
alter function public.trg_bloquear_truncate() set search_path = public;
alter function public.set_updated_at() set search_path = public;
alter function public.trg_gasto_validado() set search_path = public;
alter function public.trg_tiempo_minutos() set search_path = public;
alter function public.trg_pago_efectivo() set search_path = public;
alter function public.prefijo_serie(public.tipo_documento) set search_path = public;
revoke execute on function public.trg_auditar() from public, anon, authenticated;
