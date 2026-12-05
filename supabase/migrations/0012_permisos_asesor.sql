-- 0012 · Permisos del rol «asesor»: puede LEER y EXPORTAR, nunca escribir.
-- Requiere 0011 aplicada (en otra transacción). No destructiva: ALTER POLICY conserva nombres y solo cambia la condición.
-- Lectura (SELECT) sigue con es_miembro(); borrado sigue con es_admin() (el asesor no es admin);
-- miembros y empresas ya exigen es_admin(), así que el asesor no puede autoescalarse.
-- APLICADA en remoto el 05-12 con OK de David.

create or replace function public.puede_escribir_empresa(p_empresa uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.miembros m
    where m.empresa_id = p_empresa and m.user_id = auth.uid() and m.rol::text <> 'asesor'
  )
$$;
revoke all on function public.puede_escribir_empresa(uuid) from public;
grant execute on function public.puede_escribir_empresa(uuid) to authenticated;

create or replace function public.es_escritor_ruta(p_ruta text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select case when split_part(p_ruta, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
              then public.puede_escribir_empresa(split_part(p_ruta, '/', 1)::uuid) else false end
$$;
revoke all on function public.es_escritor_ruta(text) from public;
grant execute on function public.es_escritor_ruta(text) to authenticated;

-- Tablas de negocio: insert/update pasan de es_miembro() a puede_escribir_empresa().
do $$
declare t text;
begin
  foreach t in array array[
    'bienes_inversion','cuotas_autonomo','documento_lineas','documentos','epigrafes_iae','gastos','gastos_iva',
    'movimientos_banco','pagos','perfil_fiscal','productos_servicios','proyectos','registros_tiempo',
    'reglas_conciliacion','tareas','terceros'
  ] loop
    execute format('alter policy %I on public.%I with check (public.puede_escribir_empresa(empresa_id))', t || '_insert', t);
    execute format('alter policy %I on public.%I using (public.puede_escribir_empresa(empresa_id)) with check (public.puede_escribir_empresa(empresa_id))', t || '_update', t);
  end loop;
end $$;

-- Storage: subir, reemplazar y borrar archivos exige poder escribir; descargar sigue con es_miembro_ruta().
do $$
declare b text;
begin
  foreach b in array array['tickets','logos','pdfs'] loop
    execute format('alter policy %I on storage.objects with check (bucket_id = %L and public.es_escritor_ruta(name))', b || '_insert', b);
    execute format('alter policy %I on storage.objects using (bucket_id = %L and public.es_escritor_ruta(name)) with check (bucket_id = %L and public.es_escritor_ruta(name))', b || '_update', b, b);
    execute format('alter policy %I on storage.objects using (bucket_id = %L and public.es_escritor_ruta(name))', b || '_delete', b);
  end loop;
end $$;

-- Resuelto en 0014: las funciones SECURITY DEFINER que escriben y hoy solo comprueban es_miembro()
-- (_emitir_core, crear_enlace_firma, recalcular_estado_cobro, vf_reintentar_ya) deben pasar a
-- puede_escribir_empresa(). Se reescribirán a partir de su definición real, no de memoria.
