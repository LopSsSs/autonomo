-- 0007 · Veri*factu fase 1 (sin envío a la AEAT).
-- Fuentes: AEAT «Detalle de las especificaciones técnicas para generación de la huella o hash» v0.1.2 (27/08/2024)
--          AEAT «Detalle de las especificaciones técnicas del código QR» v0.5.0 (10/12/2025)
-- La huella ya coincidía con los 3 ejemplos oficiales (verificado el 04-12-2026). Esta migración corrige:
--   1. FechaHoraHusoGenRegistro en huso de Europe/Madrid (+01:00 / +02:00) en lugar de UTC.
--   2. URL del QR: parámetros con «URL encoding» UTF-8 y URL según el modo del sistema:
--      mientras la app NO remita los registros a la AEAT es un sistema NO VERI*FACTU → ValidarQRNoVerifactu.
--   3. Validaciones: NIF del emisor normalizado (9 caracteres), NumSerieFactura ASCII 32-126 y ≤ 60 caracteres.
-- Solo afecta a documentos emitidos DESDE ahora: los ya emitidos son inmutables y no se reescriben.

-- ── Modo del sistema informático de facturación por empresa ────────────────────────────────────────
alter table public.empresas
  add column if not exists sif_modo text not null default 'no_verifactu',
  add column if not exists sif_entorno text not null default 'produccion';
do $$ begin
  alter table public.empresas add constraint empresas_sif_modo_chk check (sif_modo in ('no_verifactu','verifactu'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.empresas add constraint empresas_sif_entorno_chk check (sif_entorno in ('produccion','pruebas'));
exception when duplicate_object then null; end $$;
comment on column public.empresas.sif_modo is
  'no_verifactu mientras la app no remita registros a la AEAT; verifactu solo cuando el envío esté operativo';

-- ── «URL encoding» UTF-8 de un valor (RFC 3986: se conservan A-Z a-z 0-9 - . _ ~) ────────────────
create or replace function public.url_codificar(p text) returns text
language sql immutable strict set search_path = public as $$
  select coalesce(string_agg(
           case when b between 48 and 57 or b between 65 and 90 or b between 97 and 122 or b in (45, 46, 95, 126)
                then chr(b) else '%' || upper(lpad(to_hex(b), 2, '0')) end, '' order by i), '')
  from (select i, get_byte(convert_to(p, 'UTF8'), i) as b
          from generate_series(0, octet_length(convert_to(p, 'UTF8')) - 1) as i) s;
$$;

-- ── URL del QR según modo y entorno ────────────────────────────────────────────────────────────────
create or replace function public.verifactu_url_qr(p_nif text, p_numserie text, p_fecha date, p_importe numeric,
                                                   p_modo text, p_entorno text) returns text
language sql immutable set search_path = public as $$
  select case when p_entorno = 'pruebas' then 'https://prewww2.aeat.es' else 'https://www2.agenciatributaria.gob.es' end
      || case when p_modo = 'verifactu' then '/wlpl/TIKE-CONT/ValidarQR?' else '/wlpl/TIKE-CONT/ValidarQRNoVerifactu?' end
      || 'nif=' || public.url_codificar(p_nif)
      || '&numserie=' || public.url_codificar(p_numserie)
      || '&fecha=' || to_char(p_fecha, 'DD-MM-YYYY')
      || '&importe=' || round(p_importe, 2)::text;
$$;

-- ── Fecha, hora y huso en Europe/Madrid, formato ISO 8601 «AAAA-MM-DDThh:mm:ss+hh:mm» ─────────────
create or replace function public.verifactu_ahora(p_ts timestamptz default now()) returns text
language sql stable set search_path = public as $$
  select to_char(p_ts at time zone 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI:SS')
      || case when (p_ts at time zone 'Europe/Madrid') >= (p_ts at time zone 'UTC') then '+' else '-' end
      || to_char(abs(extract(epoch from (p_ts at time zone 'Europe/Madrid') - (p_ts at time zone 'UTC'))) * interval '1 second', 'HH24:MI');
$$;

-- ── Emisión (misma lógica que la versión vigente + correcciones 1-3) ───────────────────────────────
create or replace function public._emitir_core(p_doc uuid) returns public.documentos
language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  d public.documentos%rowtype;
  v_anio integer; v_fecha date; v_prefijo text; v_num integer; v_ultima date;
  v_nif text; v_nombre text; r_nif text; r_nombre text; r_dir text; r_dias integer;
  v_prev text; v_seq_prev bigint; v_seq bigint; v_ts text; v_input text; v_hash text; v_tipo_fac text; v_qr text;
  v_numserie text; v_modo text; v_entorno text;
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

  insert into public.series_numeracion(empresa_id, tipo, anio, prefijo)
  values (d.empresa_id, d.tipo, v_anio, public.prefijo_serie(d.tipo))
  on conflict (empresa_id, tipo, anio) do nothing;
  update public.series_numeracion s set ultimo_numero = s.ultimo_numero + 1
   where s.empresa_id = d.empresa_id and s.tipo = d.tipo and s.anio = v_anio
   returning s.prefijo, s.ultimo_numero into v_prefijo, v_num;
  v_numserie := v_prefijo || v_anio || '-' || lpad(v_num::text, 4, '0');

  select upper(regexp_replace(coalesce(e.nif, ''), '[^A-Za-z0-9]', '', 'g')), e.razon_social, e.sif_modo, e.sif_entorno
    into v_nif, v_nombre, v_modo, v_entorno
    from public.empresas e where e.id = d.empresa_id;
  select t.nif, t.nombre, trim(concat_ws(', ', t.direccion, t.cp, t.ciudad)), t.condiciones_pago_dias
    into r_nif, r_nombre, r_dir, r_dias from public.terceros t where t.id = d.tercero_id;

  if d.tipo in ('factura','rectificativa') then
    if length(v_nif) <> 9 then
      raise exception 'El NIF del emisor (%) no es válido: revise Ajustes > Empresa', v_nif;
    end if;
    if length(v_numserie) > 60 or v_numserie !~ '^[ -~]+$' then
      raise exception 'El número de factura % debe tener como máximo 60 caracteres ASCII imprimibles', v_numserie;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('cadena:' || d.empresa_id::text, 0));
    select x.hash_actual, x.cadena_seq into v_prev, v_seq_prev from public.documentos x
     where x.empresa_id = d.empresa_id and x.cadena_seq is not null order by x.cadena_seq desc limit 1;
    v_seq := coalesce(v_seq_prev, 0) + 1;
    v_ts := public.verifactu_ahora(now());
    v_tipo_fac := case d.tipo when 'rectificativa' then 'R1' else 'F1' end;
    v_input := 'IDEmisorFactura=' || v_nif
      || '&NumSerieFactura=' || v_numserie
      || '&FechaExpedicionFactura=' || to_char(v_fecha, 'DD-MM-YYYY')
      || '&TipoFactura=' || v_tipo_fac
      || '&CuotaTotal=' || round(d.cuota_iva + d.recargo_eq, 2)::text
      || '&ImporteTotal=' || round(d.total + d.retencion_irpf, 2)::text
      || '&Huella=' || coalesce(v_prev, '')
      || '&FechaHoraHusoGenRegistro=' || v_ts;
    v_hash := upper(encode(extensions.digest(v_input, 'sha256'), 'hex'));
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
    cadena_seq = v_seq, hash_anterior = v_prev, hash_actual = v_hash,
    huella_registro = v_input, fecha_hora_registro = v_ts, qr_payload = v_qr
  where id = d.id
  returning * into d;
  return d;
end $function$;

revoke execute on function public._emitir_core(uuid) from public, anon, authenticated;
