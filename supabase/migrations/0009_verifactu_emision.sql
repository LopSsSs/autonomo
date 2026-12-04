-- 0009 · VERI*FACTU: emisión con registro de alta, anulación, subsanación, cola de remisión, certificado,
--        verificación de la cadena y exclusión de facturas anuladas en modelos. Requiere 0008.

-- ═══ 7. Emisión: crea el registro de alta en la misma transacción ═════════════════════════════════
create or replace function public._emitir_core(p_doc uuid) returns public.documentos
language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  d public.documentos%rowtype;
  v_anio integer; v_fecha date; v_prefijo text; v_num integer; v_ultima date;
  v_nif text; v_nombre text; r_nif text; r_nombre text; r_dir text; r_dias integer; r_pais text;
  v_seq_doc bigint; v_qr text; v_numserie text; v_modo text; v_entorno text;
  v_tipo_fac text; v_cuota text; v_importe text; reg public.vf_registros%rowtype;
begin
  select * into d from public.documentos where id = p_doc for update;
  if not found then raise exception 'Documento inexistente'; end if;
  if not public.es_miembro(d.empresa_id) then raise exception 'Sin permiso sobre la empresa'; end if;
  if d.emitido_at is not null then raise exception 'El documento ya está emitido (%)', d.numero_completo; end if;
  if d.tercero_id is null then raise exception 'Seleccione el cliente antes de emitir'; end if;
  if not exists (select 1 from public.documento_lineas where documento_id = d.id) then
    raise exception 'No se puede emitir un documento sin líneas';
  end if;
  if d.tipo = 'rectificativa' and d.rectifica_a_id is null then
    raise exception 'La rectificativa debe indicar la factura que rectifica';
  end if;
  if d.tipo = 'rectificativa' and not exists (
       select 1 from public.documentos o where o.id = d.rectifica_a_id and o.tipo = 'factura' and o.emitido_at is not null) then
    raise exception 'Solo se rectifican facturas ya emitidas';
  end if;

  perform set_config('app.emitiendo', 'on', true);
  perform public.recalcular_totales(d.id);
  select * into d from public.documentos where id = p_doc;

  v_fecha := coalesce(d.fecha_emision, current_date);
  v_anio := extract(year from v_fecha)::int;

  select max(fecha_emision) into v_ultima from public.documentos
   where empresa_id = d.empresa_id and tipo = d.tipo and anio = v_anio and emitido_at is not null;
  if v_ultima is not null and v_fecha < v_ultima then
    raise exception 'La fecha de emisión (%) es anterior a la última de la serie (%)', v_fecha, v_ultima;
  end if;

  select upper(regexp_replace(coalesce(e.nif, ''), '[^A-Za-z0-9]', '', 'g')), e.razon_social, e.sif_modo, e.sif_entorno
    into v_nif, v_nombre, v_modo, v_entorno
    from public.empresas e where e.id = d.empresa_id;
  select t.nif, t.nombre, trim(concat_ws(', ', t.direccion, t.cp, t.ciudad)), t.condiciones_pago_dias, upper(coalesce(t.pais, 'ES'))
    into r_nif, r_nombre, r_dir, r_dias, r_pais from public.terceros t where t.id = d.tercero_id;

  if d.tipo in ('factura','rectificativa') then
    if length(v_nif) <> 9 then
      raise exception 'El NIF del emisor (%) no es válido: revise Ajustes > Empresa', v_nif;
    end if;
    if nullif(trim(coalesce(r_nif, '')), '') is null then
      raise exception 'El cliente necesita NIF (o identificación fiscal de su país) para emitir una factura completa';
    end if;
    if r_pais = 'ES' and length(upper(regexp_replace(r_nif, '[^A-Za-z0-9]', '', 'g'))) <> 9 then
      raise exception 'El NIF del cliente (%) no es válido', r_nif;
    end if;
    if (select count(distinct (l.tipo_operacion, l.exento, l.iva_pct, coalesce(l.recargo_eq_pct, 0)))
          from public.documento_lineas l where l.documento_id = d.id) > 12 then
      raise exception 'Una factura admite como máximo 12 combinaciones distintas de impuesto';
    end if;
  end if;

  insert into public.series_numeracion(empresa_id, tipo, anio, prefijo)
  values (d.empresa_id, d.tipo, v_anio, public.prefijo_serie(d.tipo))
  on conflict (empresa_id, tipo, anio) do nothing;
  update public.series_numeracion s set ultimo_numero = s.ultimo_numero + 1
   where s.empresa_id = d.empresa_id and s.tipo = d.tipo and s.anio = v_anio
   returning s.prefijo, s.ultimo_numero into v_prefijo, v_num;
  v_numserie := v_prefijo || v_anio || '-' || lpad(v_num::text, 4, '0');

  if d.tipo in ('factura','rectificativa') then
    if length(v_numserie) > 60 or v_numserie !~ '^[ -~]+$' then
      raise exception 'El número de factura % debe tener como máximo 60 caracteres ASCII imprimibles', v_numserie;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('cadena:' || d.empresa_id::text, 0));
    select coalesce(max(x.cadena_seq), 0) + 1 into v_seq_doc from public.documentos x where x.empresa_id = d.empresa_id;
    v_tipo_fac := case d.tipo when 'rectificativa' then 'R1' else 'F1' end;
    v_cuota := round(d.cuota_iva + d.recargo_eq, 2)::text;
    v_importe := round(d.total + d.retencion_irpf, 2)::text;
    reg := public._vf_nuevo_registro(d.empresa_id, d.id, v_entorno, v_modo, 'alta', v_nif, v_numserie,
                                     to_char(v_fecha, 'DD-MM-YYYY'), v_tipo_fac, v_cuota, v_importe,
                                     null, null, null, null);
    v_qr := public.verifactu_url_qr(v_nif, v_numserie, v_fecha, d.total + d.retencion_irpf, v_modo, v_entorno);
  end if;

  update public.documentos set
    serie = v_prefijo, anio = v_anio, numero = v_num,
    numero_completo = v_numserie,
    fecha_emision = v_fecha,
    fecha_vencimiento = coalesce(d.fecha_vencimiento, v_fecha + coalesce(r_dias, 30)),
    emisor_nif = coalesce(nullif(v_nif, ''), emisor_nif), emisor_nombre = v_nombre,
    receptor_nif = r_nif, receptor_nombre = r_nombre, receptor_direccion = r_dir,
    emitido_at = now(), emitido_por = auth.uid(), estado = 'enviada',
    cadena_seq = v_seq_doc, hash_anterior = reg.huella_anterior, hash_actual = reg.huella,
    huella_registro = reg.cadena, fecha_hora_registro = reg.fecha_hora_huso, qr_payload = v_qr
  where id = d.id
  returning * into d;
  return d;
end $function$;
revoke execute on function public._emitir_core(uuid) from public, anon, authenticated;

-- ═══ 8. Anulación (factura expedida por error; distinta de la rectificativa) ══════════════════════
do $$
declare v_def text;
begin
  select pg_get_functiondef('public.trg_documento_guarda()'::regprocedure) into v_def;
  if v_def like '%if new.estado = ''anulada'' and old.tipo in (''factura'',''rectificativa'') then%' then
    v_def := replace(v_def,
      'if new.estado = ''anulada'' and old.tipo in (''factura'',''rectificativa'') then',
      'if new.estado = ''anulada'' and old.tipo in (''factura'',''rectificativa'') and coalesce(current_setting(''app.anulando'', true), '''') <> ''on'' then');
    execute v_def;
  elsif v_def not like '%app.anulando%' then
    raise exception 'No se encontró la guarda de anulación en trg_documento_guarda';
  end if;
end $$;

create or replace function public.anular_factura(p_doc uuid, p_motivo text) returns public.vf_registros
language plpgsql security definer set search_path = public, extensions as $$
declare d public.documentos%rowtype; alta public.vf_registros%rowtype; reg public.vf_registros%rowtype;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indique el motivo de la anulación'; end if;
  select * into d from public.documentos where id = p_doc for update;
  if not found then raise exception 'Documento inexistente'; end if;
  if not public.es_admin(d.empresa_id) then raise exception 'Solo el titular o un administrador puede anular facturas'; end if;
  if d.tipo not in ('factura','rectificativa') or d.emitido_at is null then
    raise exception 'Solo se anulan facturas emitidas';
  end if;
  if d.estado = 'anulada' then raise exception 'La factura % ya está anulada', d.numero_completo; end if;
  if exists (select 1 from public.documentos r where r.rectifica_a_id = d.id and r.emitido_at is not null and r.estado <> 'anulada') then
    raise exception 'La factura tiene rectificativas emitidas: anule primero las rectificativas';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cadena:' || d.empresa_id::text, 0));
  select * into alta from public.vf_registros where documento_id = d.id and tipo = 'alta' order by seq desc limit 1;
  if not found then raise exception 'La factura no tiene registro de facturación'; end if;
  reg := public._vf_nuevo_registro(
    d.empresa_id, d.id, alta.entorno, alta.modo, 'anulacion', alta.id_emisor, alta.num_serie, alta.fecha_expedicion,
    null, null, null, null, null,
    -- Si el alta nunca quedó registrada en la AEAT (rechazada), la anulación va «sin registro previo».
    case when alta.modo = 'verifactu' and alta.estado = 'rechazado'
              and not exists (select 1 from public.vf_registros z where z.documento_id = d.id and z.tipo = 'alta'
                                and z.estado in ('aceptado','aceptado_con_errores'))
         then 'S' else null end,
    trim(p_motivo));
  perform set_config('app.anulando', 'on', true);
  update public.documentos set estado = 'anulada',
         notas = concat_ws(E'\n', nullif(notas, ''), 'ANULADA ' || to_char(now() at time zone 'Europe/Madrid', 'DD-MM-YYYY') || ': ' || trim(p_motivo))
   where id = d.id;
  perform set_config('app.anulando', 'off', true);
  return reg;
end $$;
revoke execute on function public.anular_factura(uuid, text) from public, anon;
grant execute on function public.anular_factura(uuid, text) to authenticated;

-- ═══ 13. Verificación de integridad de la cadena ═════════════════════════════════════════════════
create or replace function public.vf_verificar_cadena(p_empresa uuid, p_entorno text default 'produccion') returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare r record; v_prev public.vf_registros%rowtype; v_err jsonb := '[]'::jsonb; n integer := 0; v_esperada text;
begin
  if not public.es_miembro(p_empresa) then raise exception 'Sin permiso'; end if;
  for r in select * from public.vf_registros where empresa_id = p_empresa and entorno = p_entorno order by seq loop
    n := n + 1;
    if r.seq <> n then
      v_err := v_err || jsonb_build_object('seq', r.seq, 'error', 'Hueco en la numeración de la cadena (se esperaba ' || n || ')');
    end if;
    v_esperada := case when r.tipo = 'alta'
      then public.vf_cadena_alta(r.id_emisor, r.num_serie, r.fecha_expedicion, r.tipo_factura, r.cuota_total, r.importe_total, v_prev.huella, r.fecha_hora_huso)
      else public.vf_cadena_anulacion(r.id_emisor, r.num_serie, r.fecha_expedicion, v_prev.huella, r.fecha_hora_huso) end;
    if r.cadena <> v_esperada then
      v_err := v_err || jsonb_build_object('seq', r.seq, 'registro', r.num_serie, 'error', 'Los datos no coinciden con la cadena firmada o con la huella anterior');
    end if;
    if r.huella <> public.vf_sha256(r.cadena) then
      v_err := v_err || jsonb_build_object('seq', r.seq, 'registro', r.num_serie, 'error', 'La huella no corresponde a sus datos (alteración)');
    end if;
    if r.prev_registro_id is distinct from v_prev.id then
      v_err := v_err || jsonb_build_object('seq', r.seq, 'registro', r.num_serie, 'error', 'Enlace con el registro anterior roto');
    end if;
    v_prev := r;
  end loop;
  return jsonb_build_object('entorno', p_entorno, 'registros', n, 'correcta', jsonb_array_length(v_err) = 0,
                            'ultima_huella', v_prev.huella, 'errores', v_err, 'comprobado_at', now());
end $$;
revoke execute on function public.vf_verificar_cadena(uuid, text) from public, anon;
grant execute on function public.vf_verificar_cadena(uuid, text) to authenticated;

-- ═══ 14. Las facturas anuladas no cuentan en los modelos ni en cobros ═══════════════════════════
do $$
declare f text; v_def text; v_nuevo text;
begin
  foreach f in array array['public.modelo_303(uuid,integer,integer)', 'public.modelo_347(uuid,integer)', 'public.regla_70(uuid,integer)'] loop
    begin
      v_def := pg_get_functiondef(f::regprocedure);
    exception when undefined_function or invalid_text_representation then
      raise notice 'Función % no encontrada con esa firma; se omite', f; continue;
    end;
    if v_def like '%estado <> ''anulada''%' then continue; end if;
    v_nuevo := regexp_replace(v_def, '(\w+)\.emitido_at is not null', '\1.emitido_at is not null and \1.estado <> ''anulada''', 'gi');
    if v_nuevo <> v_def then execute v_nuevo; end if;
  end loop;
end $$;

do $$
declare v text; v_def text; v_nuevo text; v_opts text[];
begin
  foreach v in array array['v_cobros_pendientes', 'v_alerta_347', 'v_cliente_360'] loop
    v_def := pg_get_viewdef(('public.' || v)::regclass, true);
    if v_def like '%<> ''anulada''::estado_documento%' then continue; end if;
    select c.reloptions into v_opts from pg_class c where c.oid = ('public.' || v)::regclass;
    v_nuevo := regexp_replace(v_def, '(\w+)\.emitido_at IS NOT NULL', '\1.emitido_at IS NOT NULL AND \1.estado <> ''anulada''::estado_documento', 'g');
    if v_nuevo <> v_def then
      execute format('create or replace view public.%I %s as %s', v,
                     case when v_opts is null then '' else 'with (' || array_to_string(v_opts, ', ') || ')' end,
                     rtrim(v_nuevo, '; ' || E'\n'));
    end if;
  end loop;
end $$;
