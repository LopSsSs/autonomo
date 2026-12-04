-- 0008 · VERI*FACTU: registros de facturación (alta/anulación), cola de remisión, certificados y trazabilidad.
-- Fuentes oficiales (AEAT): SuministroLR.xsd / SuministroInformacion.xsd / RespuestaSuministro.xsd (tikeV1.0),
--   «Descripción de los servicios web» v1.0.3, «Especificaciones huella» v0.1.2, errores.properties.
-- Principios:
--   * Cada registro es inmutable (append-only). Solo cambian sus campos de estado de remisión.
--   * Cadena única por empresa y entorno (producción / pruebas), con altas y anulaciones en orden cronológico.
--   * La remisión la hace el servidor (rutas /api/verifactu/*) con un token de trabajador; nadie más puede
--     tomar lotes, ver certificados cifrados ni registrar respuestas.
--   * No se reescribe ninguna factura emitida: se crea un registro por cada factura ya emitida (histórico, sin envío).

-- ═══ 1. Configuración del sistema informático por empresa ══════════════════════════════════════════
alter table public.empresas
  add column if not exists vf_numero_instalacion text;
update public.empresas
   set vf_numero_instalacion = 'AUT-' || to_char(created_at at time zone 'UTC', 'YYYYMMDDHH24MISS') || '-' || left(replace(id::text, '-', ''), 8)
 where vf_numero_instalacion is null;
alter table public.empresas alter column vf_numero_instalacion set not null;

-- ═══ 2. Registros de facturación ═══════════════════════════════════════════════════════════════════
create table if not exists public.vf_registros (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  documento_id uuid not null references public.documentos(id),
  entorno text not null check (entorno in ('produccion','pruebas')),
  modo text not null check (modo in ('verifactu','no_verifactu')),
  tipo text not null check (tipo in ('alta','anulacion')),
  seq bigint not null,
  -- clave del registro (IDFactura)
  id_emisor text not null,
  num_serie text not null,
  fecha_expedicion text not null,                 -- DD-MM-AAAA
  -- solo altas
  tipo_factura text check (tipo_factura in ('F1','F2','F3','R1','R2','R3','R4','R5')),
  cuota_total text,
  importe_total text,
  -- indicadores de la operación
  subsanacion text check (subsanacion in ('S','N')),
  rechazo_previo text check (rechazo_previo in ('S','N','X')),
  sin_registro_previo text check (sin_registro_previo in ('S','N')),
  -- encadenamiento
  prev_registro_id uuid references public.vf_registros(id),
  prev_id_emisor text, prev_num_serie text, prev_fecha_expedicion text, huella_anterior text,
  fecha_hora_huso text not null,
  cadena text not null,                           -- cadena exacta sobre la que se calculó la huella
  huella text not null,                           -- SHA-256 hex mayúsculas
  motivo text,                                    -- anulación / subsanación
  xml text,                                       -- XML del registro (se fija una vez, en la primera remisión)
  -- remisión
  estado text not null check (estado in ('sin_envio','pendiente','enviando','aceptado','aceptado_con_errores','rechazado')),
  intentos integer not null default 0,
  proximo_intento timestamptz not null default now(),
  bloqueado_hasta timestamptz,
  ultimo_envio_id uuid,
  csv text,
  codigo_error text,
  descripcion_error text,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (empresa_id, entorno, seq),
  constraint vf_reg_alta_campos check (tipo <> 'alta' or (tipo_factura is not null and cuota_total is not null and importe_total is not null)),
  constraint vf_reg_cadena check ((seq = 1) = (prev_registro_id is null))
);
create index if not exists vf_registros_documento_idx on public.vf_registros(documento_id);
create index if not exists vf_registros_cola_idx on public.vf_registros(estado, proximo_intento) where estado in ('pendiente','enviando');
create index if not exists vf_registros_prev_idx on public.vf_registros(prev_registro_id);
create index if not exists vf_registros_empresa_idx on public.vf_registros(empresa_id, entorno, seq desc);

-- Historial de estados de cada registro
create table if not exists public.vf_registro_eventos (
  id bigint generated always as identity primary key,
  registro_id uuid not null references public.vf_registros(id),
  empresa_id uuid not null references public.empresas(id),
  estado text not null,
  detalle text,
  at timestamptz not null default now()
);
create index if not exists vf_eventos_registro_idx on public.vf_registro_eventos(registro_id, at);
create index if not exists vf_eventos_empresa_idx on public.vf_registro_eventos(empresa_id);

-- Cada comunicación con la AEAT (petición y respuesta completas, sin secretos)
create table if not exists public.vf_envios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  entorno text not null check (entorno in ('produccion','pruebas')),
  endpoint text not null,
  registros uuid[] not null,
  iniciado_at timestamptz not null default now(),
  duracion_ms integer,
  http_status integer,
  estado_envio text,                              -- Correcto / ParcialmenteCorrecto / Incorrecto / (null si no hubo respuesta)
  csv text,
  tiempo_espera integer,
  peticion_xml text,
  respuesta_xml text,
  error text
);
create index if not exists vf_envios_empresa_idx on public.vf_envios(empresa_id, iniciado_at desc);

-- Control de flujo (art. 16.2 de la Orden): tiempo de espera entre envíos por empresa y entorno
create table if not exists public.vf_estado_flujo (
  empresa_id uuid not null references public.empresas(id),
  entorno text not null check (entorno in ('produccion','pruebas')),
  tiempo_espera integer not null default 60,
  ultimo_envio timestamptz,
  primary key (empresa_id, entorno)
);

-- Certificado electrónico (clave privada y certificados PEM cifrados con AES-256-GCM en el servidor;
-- la clave de cifrado NO está en la base de datos: variable de entorno VERIFACTU_CLAVE_CERT).
create table if not exists public.vf_certificados (
  empresa_id uuid primary key references public.empresas(id),
  cifrado text not null,
  titular_nif text,
  titular_nombre text,
  emisor text,
  numero_serie text,
  valido_desde timestamptz,
  valido_hasta timestamptz,
  subido_por uuid,
  subido_at timestamptz not null default now()
);

-- Token del trabajador de remisión (solo se guarda su SHA-256)
create table if not exists public.vf_worker (
  id integer primary key check (id = 1),
  token_hash text not null,
  updated_at timestamptz not null default now()
);

-- ═══ 3. Seguridad: RLS y permisos ═════════════════════════════════════════════════════════════════
alter table public.vf_registros enable row level security;
alter table public.vf_registro_eventos enable row level security;
alter table public.vf_envios enable row level security;
alter table public.vf_estado_flujo enable row level security;
alter table public.vf_certificados enable row level security;
alter table public.vf_worker enable row level security;

revoke all on public.vf_registros, public.vf_registro_eventos, public.vf_envios, public.vf_estado_flujo,
              public.vf_certificados, public.vf_worker from public, anon, authenticated;
grant select on public.vf_registros, public.vf_registro_eventos, public.vf_envios, public.vf_estado_flujo to authenticated;

drop policy if exists vf_registros_sel on public.vf_registros;
create policy vf_registros_sel on public.vf_registros for select to authenticated using (public.es_miembro(empresa_id));
drop policy if exists vf_eventos_sel on public.vf_registro_eventos;
create policy vf_eventos_sel on public.vf_registro_eventos for select to authenticated using (public.es_miembro(empresa_id));
drop policy if exists vf_envios_sel on public.vf_envios;
create policy vf_envios_sel on public.vf_envios for select to authenticated using (public.es_miembro(empresa_id));
drop policy if exists vf_flujo_sel on public.vf_estado_flujo;
create policy vf_flujo_sel on public.vf_estado_flujo for select to authenticated using (public.es_miembro(empresa_id));
-- vf_certificados y vf_worker: sin políticas (solo funciones SECURITY DEFINER).

-- ═══ 4. Inmutabilidad ═════════════════════════════════════════════════════════════════════════════
create or replace function public.trg_vf_registro_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Los registros de facturación no se pueden borrar';
  end if;
  if old.xml is not null and new.xml is distinct from old.xml then
    raise exception 'El XML de un registro de facturación ya fijado no se puede modificar';
  end if;
  if (to_jsonb(new) - array['estado','intentos','proximo_intento','bloqueado_hasta','ultimo_envio_id','csv',
                            'codigo_error','descripcion_error','updated_at','xml'])
     is distinct from
     (to_jsonb(old) - array['estado','intentos','proximo_intento','bloqueado_hasta','ultimo_envio_id','csv',
                            'codigo_error','descripcion_error','updated_at','xml']) then
    raise exception 'Registro de facturación inmutable: solo puede cambiar su estado de remisión';
  end if;
  if old.estado in ('aceptado','aceptado_con_errores') and new.estado not in ('aceptado','aceptado_con_errores') then
    raise exception 'Un registro aceptado por la AEAT no puede volver a otro estado';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists a_vf_registro_guarda on public.vf_registros;
create trigger a_vf_registro_guarda before update or delete on public.vf_registros
  for each row execute function public.trg_vf_registro_guarda();

create or replace function public.trg_vf_solo_insertar() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'La tabla % solo admite inserciones (trazabilidad)', tg_table_name;
end $$;
drop trigger if exists a_vf_eventos_solo_insertar on public.vf_registro_eventos;
create trigger a_vf_eventos_solo_insertar before update or delete on public.vf_registro_eventos
  for each row execute function public.trg_vf_solo_insertar();
drop trigger if exists a_vf_envios_solo_insertar on public.vf_envios;
create trigger a_vf_envios_solo_insertar before update or delete on public.vf_envios
  for each row execute function public.trg_vf_solo_insertar();

drop trigger if exists z_vf_registros_truncate on public.vf_registros;
create trigger z_vf_registros_truncate before truncate on public.vf_registros
  for each statement execute function public.trg_bloquear_truncate();
drop trigger if exists z_vf_eventos_truncate on public.vf_registro_eventos;
create trigger z_vf_eventos_truncate before truncate on public.vf_registro_eventos
  for each statement execute function public.trg_bloquear_truncate();
drop trigger if exists z_vf_envios_truncate on public.vf_envios;
create trigger z_vf_envios_truncate before truncate on public.vf_envios
  for each statement execute function public.trg_bloquear_truncate();

-- Historial automático de estados
create or replace function public.trg_vf_registro_evento() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.estado is distinct from old.estado then
    insert into public.vf_registro_eventos(registro_id, empresa_id, estado, detalle)
    values (new.id, new.empresa_id, new.estado,
            case when new.estado in ('rechazado','aceptado_con_errores')
                   then nullif(concat_ws(' ', new.codigo_error, new.descripcion_error), '')
                 when new.estado = 'pendiente' and tg_op = 'UPDATE' and new.descripcion_error is not null
                   then 'Reintento programado: ' || new.descripcion_error
                 when new.estado = 'aceptado' then nullif('CSV ' || coalesce(new.csv, ''), 'CSV ')
                 else null end);
  end if;
  return new;
end $$;
drop trigger if exists z_vf_registro_evento on public.vf_registros;
create trigger z_vf_registro_evento after insert or update on public.vf_registros
  for each row execute function public.trg_vf_registro_evento();

-- ═══ 5. Utilidades ════════════════════════════════════════════════════════════════════════════════
create or replace function public.vf_token_ok(p_token text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(p_token, '') <> ''
     and exists (select 1 from public.vf_worker w
                  where w.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex'));
$$;
revoke execute on function public.vf_token_ok(text) from public, anon, authenticated;

create or replace function public.vf_sha256(p text) returns text
language sql immutable set search_path = public, extensions as $$
  select upper(encode(extensions.digest(p, 'sha256'), 'hex'));
$$;

create or replace function public.vf_cadena_alta(p_emisor text, p_num text, p_fecha text, p_tipo text, p_cuota text,
                                                 p_importe text, p_prev text, p_ts text) returns text
language sql immutable set search_path = public as $$
  select 'IDEmisorFactura=' || p_emisor || '&NumSerieFactura=' || p_num || '&FechaExpedicionFactura=' || p_fecha
      || '&TipoFactura=' || p_tipo || '&CuotaTotal=' || p_cuota || '&ImporteTotal=' || p_importe
      || '&Huella=' || coalesce(p_prev, '') || '&FechaHoraHusoGenRegistro=' || p_ts;
$$;

create or replace function public.vf_cadena_anulacion(p_emisor text, p_num text, p_fecha text, p_prev text, p_ts text) returns text
language sql immutable set search_path = public as $$
  select 'IDEmisorFacturaAnulada=' || p_emisor || '&NumSerieFacturaAnulada=' || p_num
      || '&FechaExpedicionFacturaAnulada=' || p_fecha || '&Huella=' || coalesce(p_prev, '')
      || '&FechaHoraHusoGenRegistro=' || p_ts;
$$;

-- Crea un registro encadenado (alta o anulación). Debe llamarse con el bloqueo de cadena de la empresa tomado.
create or replace function public._vf_nuevo_registro(
  p_empresa uuid, p_documento uuid, p_entorno text, p_modo text, p_tipo text,
  p_emisor text, p_num text, p_fecha text, p_tipo_factura text, p_cuota text, p_importe text,
  p_subsanacion text, p_rechazo_previo text, p_sin_registro_previo text, p_motivo text
) returns public.vf_registros
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prev public.vf_registros%rowtype; v_ts text; v_cadena text; r public.vf_registros%rowtype;
begin
  select * into v_prev from public.vf_registros
   where empresa_id = p_empresa and entorno = p_entorno order by seq desc limit 1;
  v_ts := public.verifactu_ahora(clock_timestamp());
  if p_tipo = 'alta' then
    v_cadena := public.vf_cadena_alta(p_emisor, p_num, p_fecha, p_tipo_factura, p_cuota, p_importe, v_prev.huella, v_ts);
  else
    v_cadena := public.vf_cadena_anulacion(p_emisor, p_num, p_fecha, v_prev.huella, v_ts);
  end if;
  insert into public.vf_registros(
    empresa_id, documento_id, entorno, modo, tipo, seq, id_emisor, num_serie, fecha_expedicion,
    tipo_factura, cuota_total, importe_total, subsanacion, rechazo_previo, sin_registro_previo,
    prev_registro_id, prev_id_emisor, prev_num_serie, prev_fecha_expedicion, huella_anterior,
    fecha_hora_huso, cadena, huella, motivo, estado)
  values (
    p_empresa, p_documento, p_entorno, p_modo, p_tipo, coalesce(v_prev.seq, 0) + 1, p_emisor, p_num, p_fecha,
    p_tipo_factura, p_cuota, p_importe, p_subsanacion, p_rechazo_previo, p_sin_registro_previo,
    v_prev.id, v_prev.id_emisor, v_prev.num_serie, v_prev.fecha_expedicion, v_prev.huella,
    v_ts, v_cadena, public.vf_sha256(v_cadena), p_motivo,
    case when p_modo = 'verifactu' then 'pendiente' else 'sin_envio' end)
  returning * into r;
  return r;
end $$;
revoke execute on function public._vf_nuevo_registro(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text)
  from public, anon, authenticated;

-- ═══ 6. Histórico: un registro por cada factura ya emitida (no se reenvía nada) ═══════════════════
do $$
declare d record; v_prev public.vf_registros%rowtype; r public.vf_registros%rowtype; v_seq bigint;
begin
  for d in
    select x.* from public.documentos x
     where x.cadena_seq is not null and x.huella_registro is not null
       and not exists (select 1 from public.vf_registros v where v.documento_id = x.id)
     order by x.empresa_id, x.cadena_seq
  loop
    select * into v_prev from public.vf_registros
     where empresa_id = d.empresa_id and entorno = 'produccion' order by seq desc limit 1;
    v_seq := coalesce(v_prev.seq, 0) + 1;
    insert into public.vf_registros(
      empresa_id, documento_id, entorno, modo, tipo, seq, id_emisor, num_serie, fecha_expedicion,
      tipo_factura, cuota_total, importe_total, prev_registro_id, prev_id_emisor, prev_num_serie,
      prev_fecha_expedicion, huella_anterior, fecha_hora_huso, cadena, huella, motivo, estado, created_at)
    values (
      d.empresa_id, d.id, 'produccion', 'no_verifactu', 'alta', v_seq,
      substring(d.huella_registro from 'IDEmisorFactura=([^&]*)'),
      substring(d.huella_registro from 'NumSerieFactura=([^&]*)'),
      substring(d.huella_registro from 'FechaExpedicionFactura=([^&]*)'),
      substring(d.huella_registro from 'TipoFactura=([^&]*)'),
      substring(d.huella_registro from 'CuotaTotal=([^&]*)'),
      substring(d.huella_registro from 'ImporteTotal=([^&]*)'),
      v_prev.id, v_prev.id_emisor, v_prev.num_serie, v_prev.fecha_expedicion,
      nullif(substring(d.huella_registro from 'Huella=([^&]*)'), ''),
      d.fecha_hora_registro, d.huella_registro, d.hash_actual,
      'Histórico: factura emitida antes de activar la remisión (sin envío)', 'sin_envio', coalesce(d.emitido_at, now()))
    returning * into r;
  end loop;
end $$;

