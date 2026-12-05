-- 0021 · Endurecimiento: los ayudantes de permisos de 0012 no tienen sentido sin sesión (con anon devuelven false).
-- Supabase concede EXECUTE a anon por privilegios por defecto; se retira explícitamente. No destructiva.
revoke execute on function public.puede_escribir_empresa(uuid) from anon;
revoke execute on function public.es_escritor_ruta(text) from anon;
