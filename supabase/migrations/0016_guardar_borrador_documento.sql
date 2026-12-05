-- 0016 · Guardado ATÓMICO de un borrador (cabecera + líneas en una sola transacción).
-- Antes eran 3-4 peticiones sueltas (cabecera, upsert de líneas, lectura, borrado de sobrantes): si una fallaba,
-- el borrador quedaba a medias. SECURITY INVOKER: RLS y los triggers existentes (cálculo por línea, bloqueo de
-- documentos emitidos, a0_linea_no_mover) siguen aplicando igual. Requiere 0012 (puede_escribir_empresa).
-- El cliente usa el camino antiguo si esta función aún no existe (PGRST202).
-- APLICADA en remoto el 05-12 con OK de David.
create or replace function public.guardar_borrador_documento(p_empresa uuid, p_id uuid, p_doc jsonb, p_lineas jsonb)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := p_id;
  v_emitido timestamptz;
begin
  if not public.puede_escribir_empresa(p_empresa) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if jsonb_typeof(p_doc) is distinct from 'object' or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Datos del documento no válidos' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) > 500 then raise exception 'Demasiadas líneas (máximo 500)' using errcode = '22023'; end if;

  if v_id is null then
    insert into public.documentos (empresa_id, tipo, documento_origen_id, rectifica_a_id, tercero_id, proyecto_id, fecha_emision,
                                   fecha_vencimiento, forma_pago, iban_cobro, notas, motivo_rectificacion)
    values (p_empresa, (p_doc->>'tipo')::public.tipo_documento, nullif(p_doc->>'documento_origen_id', '')::uuid,
            nullif(p_doc->>'rectifica_a_id', '')::uuid, nullif(p_doc->>'tercero_id', '')::uuid, nullif(p_doc->>'proyecto_id', '')::uuid,
            nullif(p_doc->>'fecha_emision', '')::date, nullif(p_doc->>'fecha_vencimiento', '')::date, nullif(p_doc->>'forma_pago', ''),
            nullif(p_doc->>'iban_cobro', ''), nullif(p_doc->>'notas', ''), nullif(p_doc->>'motivo_rectificacion', ''))
    returning id into v_id;
  else
    -- Bloqueo de la fila: dos pestañas guardando el mismo borrador se serializan en vez de mezclar líneas.
    select emitido_at into v_emitido from public.documentos where id = v_id and empresa_id = p_empresa for update;
    if not found then raise exception 'Documento inexistente' using errcode = 'P0002'; end if;
    if v_emitido is not null then raise exception 'El documento ya está emitido y no se puede modificar' using errcode = '55000'; end if;
    update public.documentos set
      tercero_id = nullif(p_doc->>'tercero_id', '')::uuid, proyecto_id = nullif(p_doc->>'proyecto_id', '')::uuid,
      fecha_emision = nullif(p_doc->>'fecha_emision', '')::date, fecha_vencimiento = nullif(p_doc->>'fecha_vencimiento', '')::date,
      forma_pago = nullif(p_doc->>'forma_pago', ''), iban_cobro = nullif(p_doc->>'iban_cobro', ''), notas = nullif(p_doc->>'notas', ''),
      motivo_rectificacion = nullif(p_doc->>'motivo_rectificacion', '')
    where id = v_id;
  end if;

  -- Una línea con un id que ya pertenece a OTRO documento no se mueve ni se duplica: se rechaza.
  if exists (select 1 from jsonb_array_elements(p_lineas) l join public.documento_lineas x on x.id = nullif(l->>'id', '')::uuid
             where x.documento_id <> v_id) then
    raise exception 'Línea de otro documento' using errcode = '22023';
  end if;

  insert into public.documento_lineas (id, empresa_id, documento_id, orden, producto_id, epigrafe_id, concepto, cantidad, precio_unitario,
                                       descuento_pct, iva_pct, exento, tipo_operacion, recargo_eq_pct, irpf_pct)
  select coalesce(nullif(l->>'id', '')::uuid, gen_random_uuid()), p_empresa, v_id, (t.ord - 1)::int,
         nullif(l->>'producto_id', '')::uuid, nullif(l->>'epigrafe_id', '')::uuid, coalesce(l->>'concepto', ''),
         coalesce((l->>'cantidad')::numeric, 0), coalesce((l->>'precio_unitario')::numeric, 0), coalesce((l->>'descuento_pct')::numeric, 0),
         coalesce((l->>'iva_pct')::numeric, 21), coalesce((l->>'exento')::boolean, false),
         coalesce(nullif(l->>'tipo_operacion', ''), 'general')::public.tipo_operacion,
         nullif(l->>'recargo_eq_pct', '')::numeric, coalesce((l->>'irpf_pct')::numeric, 0)
    from jsonb_array_elements(p_lineas) with ordinality as t(l, ord)
  on conflict (id) do update set
    orden = excluded.orden, producto_id = excluded.producto_id, epigrafe_id = excluded.epigrafe_id, concepto = excluded.concepto,
    cantidad = excluded.cantidad, precio_unitario = excluded.precio_unitario, descuento_pct = excluded.descuento_pct,
    iva_pct = excluded.iva_pct, exento = excluded.exento, tipo_operacion = excluded.tipo_operacion,
    recargo_eq_pct = excluded.recargo_eq_pct, irpf_pct = excluded.irpf_pct;

  delete from public.documento_lineas
   where documento_id = v_id
     and id not in (select nullif(l->>'id', '')::uuid from jsonb_array_elements(p_lineas) l where nullif(l->>'id', '') is not null);

  return v_id;
end $$;
revoke all on function public.guardar_borrador_documento(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.guardar_borrador_documento(uuid, uuid, jsonb, jsonb) to authenticated;
