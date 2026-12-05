-- 0014 · Las funciones SECURITY DEFINER que ESCRIBEN y solo comprobaban es_miembro() pasan a
-- puede_escribir_empresa() (de 0012), para que el rol «asesor» no pueda emitir, crear enlaces de firma,
-- recalcular cobros ni reintentar envíos VERI*FACTU.
-- Se parte de la definición REAL de cada función en la base de datos (pg_get_functiondef), no de una copia:
-- se sustituye exactamente una llamada a es_miembro( y, si no hay exactamente una, la migración aborta entera.
-- Requiere 0011 y 0012. APLICADA en remoto el 05-12 con OK de David.
do $$
declare
  f text;
  def text;
  nuevo text;
  n int;
begin
  foreach f in array array[
    'public._emitir_core(uuid)', 'public.crear_enlace_firma(uuid)',
    'public.recalcular_estado_cobro(uuid)', 'public.vf_reintentar_ya(uuid)'
  ] loop
    def := pg_get_functiondef(f::regprocedure);
    select count(*) into n from regexp_matches(def, '(public\.)?es_miembro\(', 'g');
    if n <> 1 then
      raise exception 'Se esperaba 1 llamada a es_miembro( en %, hay %: revisar a mano', f, n;
    end if;
    nuevo := regexp_replace(def, '(public\.)?es_miembro\(', 'public.puede_escribir_empresa(');
    execute nuevo;  -- CREATE OR REPLACE FUNCTION con el mismo cuerpo, solo cambia la comprobación de permiso
  end loop;
end $$;
