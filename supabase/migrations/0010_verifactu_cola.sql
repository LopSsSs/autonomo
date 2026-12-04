-- 0010 · VERI*FACTU: subsanación, configuración, certificado cifrado y cola de remisión (token de trabajador). Requiere 0009.

-- ═══ 9. Subsanación de un registro rechazado o aceptado con errores ═════════════════════════════
create or replace function public.vf_subsanar(p_registro uuid) returns public.vf_registros
language plpgsql security definer set search_path = public, extensions as $$
declare o public.vf_registros%rowtype; reg public.vf_registros%rowtype;
begin
  select * into o from public.vf_registros where id = p_registro;
  if not found then raise exception 'Registro inexistente'; end if;
  if not public.es_admin(o.empresa_id) then raise exception 'Sin permiso'; end if;
  if o.modo <> 'verifactu' then raise exception 'Solo se subsanan registros remitidos a la AEAT'; end if;
  if o.estado not in ('rechazado','aceptado_con_errores') then
    raise exception 'Solo se subsanan registros rechazados o aceptados con errores';
  end if;
  if exists (select 1 from public.vf_registros n where n.documento_id = o.documento_id and n.tipo = o.tipo and n.seq > o.seq) then
    raise exception 'Este registro ya tiene un registro posterior (subsanación o anulación)';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cadena:' || o.empresa_id::text, 0));
  if o.tipo = 'alta' then
    reg := public._vf_nuevo_registro(o.empresa_id, o.documento_id, o.entorno, o.modo, 'alta', o.id_emisor, o.num_serie,
             o.fecha_expedicion, o.tipo_factura, o.cuota_total, o.importe_total,
             'S', case when o.estado = 'rechazado' then 'X' else null end, null,
             'Subsanación de registro ' || o.estado || coalesce(' (' || o.codigo_error || ')', ''));
  else
    reg := public._vf_nuevo_registro(o.empresa_id, o.documento_id, o.entorno, o.modo, 'anulacion', o.id_emisor, o.num_serie,
             o.fecha_expedicion, null, null, null, null,
             case when o.estado = 'rechazado' then 'S' else null end, o.sin_registro_previo, o.motivo);
  end if;
  return reg;
end $$;
revoke execute on function public.vf_subsanar(uuid) from public, anon;
grant execute on function public.vf_subsanar(uuid) to authenticated;

-- Reintentar ya (adelanta el próximo intento de los pendientes de la empresa)
create or replace function public.vf_reintentar_ya(p_empresa uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.es_miembro(p_empresa) then raise exception 'Sin permiso'; end if;
  update public.vf_registros set proximo_intento = now()
   where empresa_id = p_empresa and estado = 'pendiente' and proximo_intento > now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.vf_reintentar_ya(uuid) from public, anon;
grant execute on function public.vf_reintentar_ya(uuid) to authenticated;

-- ═══ 10. Configuración del modo y entorno ════════════════════════════════════════════════════════
create or replace function public.vf_configurar(p_empresa uuid, p_modo text, p_entorno text) returns public.empresas
language plpgsql security definer set search_path = public as $$
declare e public.empresas%rowtype; c public.vf_certificados%rowtype;
begin
  if not public.es_admin(p_empresa) then raise exception 'Solo el titular o un administrador'; end if;
  if p_modo not in ('verifactu','no_verifactu') or p_entorno not in ('produccion','pruebas') then
    raise exception 'Valores no válidos';
  end if;
  select * into e from public.empresas where id = p_empresa for update;
  if p_modo = 'verifactu' then
    select * into c from public.vf_certificados where empresa_id = p_empresa;
    if not found then raise exception 'Suba primero el certificado electrónico'; end if;
    if c.valido_hasta is not null and c.valido_hasta < now() then raise exception 'El certificado está caducado'; end if;
  end if;
  -- Art. 3 RD 1007/2023 (Reglamento SIF): quien opta por VERI*FACTU lo mantiene durante el año natural.
  if e.sif_modo = 'verifactu' and p_modo = 'no_verifactu' and exists (
       select 1 from public.vf_registros r where r.empresa_id = p_empresa and r.entorno = 'produccion' and r.modo = 'verifactu'
          and extract(year from r.created_at at time zone 'Europe/Madrid') = extract(year from now() at time zone 'Europe/Madrid')) then
    raise exception 'Ya hay registros VERI*FACTU en producción este año: el modo no se puede desactivar hasta el año que viene';
  end if;
  update public.empresas set sif_modo = p_modo, sif_entorno = p_entorno where id = p_empresa returning * into e;
  return e;
end $$;
revoke execute on function public.vf_configurar(uuid, text, text) from public, anon;
grant execute on function public.vf_configurar(uuid, text, text) to authenticated;

-- ═══ 11. Certificado: guardar (ya cifrado por el servidor) y consultar metadatos ═════════════════
create or replace function public.vf_certificado_guardar(p_empresa uuid, p_cifrado text, p_titular_nif text, p_titular_nombre text,
                                                         p_emisor text, p_serie text, p_desde timestamptz, p_hasta timestamptz)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin(p_empresa) then raise exception 'Solo el titular o un administrador'; end if;
  if coalesce(p_cifrado, '') !~ '^v1:' then raise exception 'Certificado no cifrado'; end if;
  insert into public.vf_certificados(empresa_id, cifrado, titular_nif, titular_nombre, emisor, numero_serie, valido_desde, valido_hasta, subido_por)
  values (p_empresa, p_cifrado, p_titular_nif, p_titular_nombre, p_emisor, p_serie, p_desde, p_hasta, auth.uid())
  on conflict (empresa_id) do update set cifrado = excluded.cifrado, titular_nif = excluded.titular_nif,
    titular_nombre = excluded.titular_nombre, emisor = excluded.emisor, numero_serie = excluded.numero_serie,
    valido_desde = excluded.valido_desde, valido_hasta = excluded.valido_hasta, subido_por = excluded.subido_por, subido_at = now();
end $$;
revoke execute on function public.vf_certificado_guardar(uuid,text,text,text,text,text,timestamptz,timestamptz) from public, anon;
grant execute on function public.vf_certificado_guardar(uuid,text,text,text,text,text,timestamptz,timestamptz) to authenticated;

create or replace function public.vf_certificado_info(p_empresa uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.es_miembro(p_empresa) then (
    select jsonb_build_object('titular_nif', c.titular_nif, 'titular_nombre', c.titular_nombre, 'emisor', c.emisor,
                              'numero_serie', c.numero_serie, 'valido_desde', c.valido_desde, 'valido_hasta', c.valido_hasta,
                              'subido_at', c.subido_at)
      from public.vf_certificados c where c.empresa_id = p_empresa) end;
$$;
revoke execute on function public.vf_certificado_info(uuid) from public, anon;
grant execute on function public.vf_certificado_info(uuid) to authenticated;

create or replace function public.vf_certificado_borrar(p_empresa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin(p_empresa) then raise exception 'Solo el titular o un administrador'; end if;
  if (select sif_modo from public.empresas where id = p_empresa) = 'verifactu' then
    raise exception 'Desactive antes la remisión VERI*FACTU o suba otro certificado';
  end if;
  delete from public.vf_certificados where empresa_id = p_empresa;
end $$;
revoke execute on function public.vf_certificado_borrar(uuid) from public, anon;
grant execute on function public.vf_certificado_borrar(uuid) to authenticated;

-- ═══ 12. Cola de remisión (solo con token de trabajador) ═════════════════════════════════════════
-- Toma el siguiente lote listo (orden de cadena, ≤ 1000, respetando el tiempo de espera de la AEAT).
create or replace function public.vf_lote_tomar(p_token text, p_empresa uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g record; f public.vf_estado_flujo%rowtype; v_ids uuid[]; v_res jsonb;
begin
  if not public.vf_token_ok(p_token) then raise exception 'No autorizado'; end if;
  for g in
    select r.empresa_id, r.entorno, min(r.seq) as min_seq, count(*) as n
      from public.vf_registros r
     where r.modo = 'verifactu'
       and (r.estado = 'pendiente' or (r.estado = 'enviando' and r.bloqueado_hasta < now()))
       and (p_empresa is null or r.empresa_id = p_empresa)
     group by r.empresa_id, r.entorno
     order by min(r.created_at)
  loop
    perform pg_advisory_xact_lock(hashtextextended('vfenvio:' || g.empresa_id::text || ':' || g.entorno, 0));
    -- otro envío de este grupo en curso
    if exists (select 1 from public.vf_registros x where x.empresa_id = g.empresa_id and x.entorno = g.entorno
                 and x.estado = 'enviando' and x.bloqueado_hasta >= now()) then continue; end if;
    -- el primero de la cadena aún en espera de reintento
    if exists (select 1 from public.vf_registros x where x.empresa_id = g.empresa_id and x.entorno = g.entorno
                 and x.seq = g.min_seq and x.estado = 'pendiente' and x.proximo_intento > now()) then continue; end if;
    -- sin certificado no se puede enviar
    if not exists (select 1 from public.vf_certificados c where c.empresa_id = g.empresa_id) then continue; end if;
    select * into f from public.vf_estado_flujo where empresa_id = g.empresa_id and entorno = g.entorno;
    if f.ultimo_envio is not null and g.n < 1000
       and now() < f.ultimo_envio + make_interval(secs => f.tiempo_espera) then continue; end if;

    with sel as (
      select x.id from public.vf_registros x
       where x.empresa_id = g.empresa_id and x.entorno = g.entorno and x.modo = 'verifactu'
         and (x.estado = 'pendiente' or (x.estado = 'enviando' and x.bloqueado_hasta < now()))
       order by x.seq limit 1000 for update)
    update public.vf_registros r set estado = 'enviando', bloqueado_hasta = now() + interval '3 minutes', intentos = r.intentos + 1
      from sel where r.id = sel.id;
    select array_agg(x.id order by x.seq) into v_ids from public.vf_registros x
     where x.empresa_id = g.empresa_id and x.entorno = g.entorno and x.estado = 'enviando' and x.bloqueado_hasta > now();
    if v_ids is null then continue; end if;

    select jsonb_build_object(
      'empresa_id', e.id, 'entorno', g.entorno,
      'empresa', jsonb_build_object('nif', upper(regexp_replace(e.nif, '[^A-Za-z0-9]', '', 'g')), 'nombre', e.razon_social,
                                    'numero_instalacion', e.vf_numero_instalacion),
      'certificado', (select jsonb_build_object('cifrado', c.cifrado, 'titular_nif', c.titular_nif, 'titular_nombre', c.titular_nombre,
                                                'valido_hasta', c.valido_hasta)
                        from public.vf_certificados c where c.empresa_id = e.id),
      'registros', (
        select jsonb_agg(jsonb_build_object(
          'registro', to_jsonb(r),
          'documento', (select jsonb_build_object('tipo', d.tipo, 'receptor_nif', d.receptor_nif, 'receptor_nombre', d.receptor_nombre,
                                                  'emisor_nombre', d.emisor_nombre, 'motivo_rectificacion', d.motivo_rectificacion,
                                                  'notas', d.notas,
                                                  'pais_receptor', (select upper(coalesce(t.pais, 'ES')) from public.terceros t where t.id = d.tercero_id),
                                                  'rectificada', (select jsonb_build_object('nif', o.emisor_nif, 'numero', o.numero_completo,
                                                                                            'fecha', to_char(o.fecha_emision, 'DD-MM-YYYY'))
                                                                    from public.documentos o where o.id = d.rectifica_a_id))
                          from public.documentos d where d.id = r.documento_id),
          'lineas', (select coalesce(jsonb_agg(jsonb_build_object('concepto', l.concepto, 'base', l.base, 'iva_pct', l.iva_pct,
                                                                  'cuota_iva', l.cuota_iva, 'exento', l.exento, 'tipo_operacion', l.tipo_operacion,
                                                                  'recargo_eq_pct', l.recargo_eq_pct, 'cuota_recargo', l.cuota_recargo)
                                               order by l.orden), '[]'::jsonb)
                       from public.documento_lineas l where l.documento_id = r.documento_id)
        ) order by r.seq)
        from public.vf_registros r where r.id = any(v_ids))
    ) into v_res
    from public.empresas e where e.id = g.empresa_id;
    return v_res;
  end loop;
  return null;
end $$;
revoke execute on function public.vf_lote_tomar(text, uuid) from public, authenticated;
grant execute on function public.vf_lote_tomar(text, uuid) to anon;

-- Registra el resultado de una comunicación (respuesta de la AEAT o fallo de transporte).
create or replace function public.vf_lote_resultado(p_token text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_envio uuid; v_ids uuid[]; l jsonb; x jsonb; v_empresa uuid := (p->>'empresa_id')::uuid; v_entorno text := p->>'entorno';
begin
  if not public.vf_token_ok(p_token) then raise exception 'No autorizado'; end if;
  select array_agg(value::uuid) into v_ids from jsonb_array_elements_text(p->'registros');
  if exists (select 1 from public.vf_registros r where r.id = any(v_ids) and (r.empresa_id <> v_empresa or r.entorno <> v_entorno)) then
    raise exception 'Lote incoherente';
  end if;

  insert into public.vf_envios(empresa_id, entorno, endpoint, registros, iniciado_at, duracion_ms, http_status, estado_envio, csv,
                               tiempo_espera, peticion_xml, respuesta_xml, error)
  values (v_empresa, v_entorno, p->>'endpoint', v_ids, coalesce((p->>'iniciado_at')::timestamptz, now()),
          (p->>'duracion_ms')::int, (p->>'http_status')::int, p->>'estado_envio', p->>'csv',
          (p->>'tiempo_espera')::int, p->>'peticion_xml', p->>'respuesta_xml', p->>'error')
  returning id into v_envio;

  -- XML de cada registro (se fija la primera vez)
  for x in select * from jsonb_array_elements(coalesce(p->'xmls', '[]'::jsonb)) loop
    update public.vf_registros set xml = x->>'xml' where id = (x->>'registro_id')::uuid and xml is null;
  end loop;

  if (p->>'http_status') is not null and (p->>'tiempo_espera') is not null then
    insert into public.vf_estado_flujo(empresa_id, entorno, tiempo_espera, ultimo_envio)
    values (v_empresa, v_entorno, (p->>'tiempo_espera')::int, now())
    on conflict (empresa_id, entorno) do update set tiempo_espera = excluded.tiempo_espera, ultimo_envio = excluded.ultimo_envio;
  elsif (p->>'http_status') is not null then
    insert into public.vf_estado_flujo(empresa_id, entorno, ultimo_envio) values (v_empresa, v_entorno, now())
    on conflict (empresa_id, entorno) do update set ultimo_envio = excluded.ultimo_envio;
  end if;

  -- Respuestas por registro
  for l in select * from jsonb_array_elements(coalesce(p->'lineas', '[]'::jsonb)) loop
    update public.vf_registros r set
      estado = l->>'estado', csv = coalesce(p->>'csv', r.csv), codigo_error = l->>'codigo', descripcion_error = l->>'descripcion',
      bloqueado_hasta = null, ultimo_envio_id = v_envio
     where r.id = (l->>'registro_id')::uuid and r.estado = 'enviando'
       and l->>'estado' in ('aceptado','aceptado_con_errores','rechazado');
  end loop;

  -- Lo que siga «enviando» (fallo de transporte o sin línea de respuesta) vuelve a la cola con espera creciente.
  update public.vf_registros r set
    estado = 'pendiente', bloqueado_hasta = null, ultimo_envio_id = v_envio,
    descripcion_error = left(coalesce(p->>'error', 'Sin respuesta de la AEAT para este registro'), 500),
    proximo_intento = now() + make_interval(secs => least(3600, 60 * power(2, greatest(r.intentos - 1, 0)))::int)
   where r.id = any(v_ids) and r.estado = 'enviando';
end $$;
revoke execute on function public.vf_lote_resultado(text, jsonb) from public, authenticated;
grant execute on function public.vf_lote_resultado(text, jsonb) to anon;

-- Certificado cifrado para una comprobación de conexión (solo trabajador)
create or replace function public.vf_certificado_cifrado(p_token text, p_empresa uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.vf_token_ok(p_token) then raise exception 'No autorizado'; end if;
  return (select jsonb_build_object('cifrado', c.cifrado, 'titular_nif', c.titular_nif, 'titular_nombre', c.titular_nombre,
                                    'empresa_nif', upper(regexp_replace(e.nif, '[^A-Za-z0-9]', '', 'g')), 'empresa_nombre', e.razon_social,
                                    'entorno', e.sif_entorno)
            from public.vf_certificados c join public.empresas e on e.id = c.empresa_id where c.empresa_id = p_empresa);
end $$;
revoke execute on function public.vf_certificado_cifrado(text, uuid) from public, authenticated;
grant execute on function public.vf_certificado_cifrado(text, uuid) to anon;

