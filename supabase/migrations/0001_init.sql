-- ============================================================================
-- LOPS ERP · Migración 0001 (Fase 1) · PostgreSQL 17 / Supabase
-- ERP ligero para autónomos y pymes de España: facturación, gastos, fiscal,
-- banco, CRM, tareas y tiempo. Multi-tenant con RLS.
--
-- Principios:
--  * Todo dato de negocio lleva empresa_id y RLS (es_miembro / es_admin).
--  * La numeración y el hash Veri*factu SOLO los asigna emitir_documento().
--  * Tras emitir, el documento y sus líneas son inmutables; no se puede borrar
--    (se corrige con factura rectificativa R-).
--  * audit_log es append-only con hash encadenado.
-- NO ejecutar contra producción sin revisión. Probar primero en una rama/proyecto vacío.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. TIPOS
-- ---------------------------------------------------------------------------
do $$ begin create type public.rol_miembro as enum ('owner','admin','member'); exception when duplicate_object then null; end $$;
do $$ begin create type public.regimen_fiscal as enum ('autonomo','sociedad'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_documento as enum ('presupuesto','albaran','factura','rectificativa'); exception when duplicate_object then null; end $$;
do $$ begin create type public.estado_documento as enum ('borrador','enviada','aceptada','rechazada','pagada','parcialmente_pagada','vencida','anulada'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_tercero as enum ('cliente','proveedor','ambos'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_iva as enum ('21','10','4','0','exento'); exception when duplicate_object then null; end $$;
do $$ begin create type public.categoria_gasto as enum ('suministros','alquiler','servicios_profesionales','material_oficina','software','transporte','combustible','comidas','publicidad','seguros','formacion','impuestos_tasas','cuota_autonomo','equipos','otros'); exception when duplicate_object then null; end $$;
do $$ begin create type public.estado_tarea as enum ('pendiente','en_curso','hecha'); exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. UTILIDADES GENERALES
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function public.prefijo_serie(p_tipo public.tipo_documento) returns text
language sql immutable as $$
  select case p_tipo when 'factura' then 'F-' when 'presupuesto' then 'P-' when 'albaran' then 'A-' when 'rectificativa' then 'R-' end
$$;

-- ---------------------------------------------------------------------------
-- 3. MULTI-TENANT: empresas y miembros
-- ---------------------------------------------------------------------------
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  nif text not null,
  razon_social text not null,
  nombre_comercial text,
  direccion text, cp text, ciudad text, provincia text,
  pais char(2) not null default 'ES',
  email text, telefono text,
  iban text,
  logo_path text,
  regimen public.regimen_fiscal not null default 'autonomo',
  recargo_equivalencia boolean not null default false,
  irpf_defecto numeric(4,2) not null default 0 check (irpf_defecto in (0,1,2,7,15)),
  moneda char(3) not null default 'EUR',
  creada_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.miembros (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rol public.rol_miembro not null default 'member',
  created_at timestamptz not null default now(),
  primary key (empresa_id, user_id)
);
create index if not exists miembros_user_idx on public.miembros(user_id);

create or replace function public.es_miembro(p_empresa uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.miembros m where m.empresa_id = p_empresa and m.user_id = auth.uid())
$$;

create or replace function public.rol_en(p_empresa uuid) returns public.rol_miembro
language sql stable security definer set search_path = public as $$
  select m.rol from public.miembros m where m.empresa_id = p_empresa and m.user_id = auth.uid() limit 1
$$;

create or replace function public.es_admin(p_empresa uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.rol_en(p_empresa) in ('owner','admin'), false)
$$;

-- Alta de empresa: la única vía para crear una empresa y quedar como owner.
create or replace function public.crear_empresa(
  p_nif text, p_razon_social text, p_regimen public.regimen_fiscal default 'autonomo',
  p_direccion text default null, p_cp text default null, p_ciudad text default null,
  p_provincia text default null, p_email text default null, p_iban text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Hace falta iniciar sesión'; end if;
  if coalesce(trim(p_nif),'') = '' or coalesce(trim(p_razon_social),'') = '' then
    raise exception 'NIF y razón social son obligatorios';
  end if;
  insert into public.empresas(nif, razon_social, regimen, direccion, cp, ciudad, provincia, email, iban)
  values (upper(trim(p_nif)), trim(p_razon_social), p_regimen, p_direccion, p_cp, p_ciudad, p_provincia, p_email, p_iban)
  returning id into v_id;
  insert into public.miembros(empresa_id, user_id, rol) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4. TERCEROS, PRODUCTOS Y PROYECTOS
-- ---------------------------------------------------------------------------
create table if not exists public.terceros (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tipo public.tipo_tercero not null default 'cliente',
  nif text,
  nombre text not null,
  nombre_comercial text,
  email text, telefono text, persona_contacto text,
  direccion text, cp text, ciudad text, provincia text,
  pais char(2) not null default 'ES',
  condiciones_pago_dias integer not null default 30 check (condiciones_pago_dias between 0 and 365),
  forma_pago text,
  iban text,
  recargo_equivalencia boolean not null default false,
  notas text,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, empresa_id)
);
create unique index if not exists terceros_nif_uq on public.terceros(empresa_id, upper(nif)) where nif is not null;
create index if not exists terceros_busqueda_idx on public.terceros(empresa_id, lower(nombre));

create table if not exists public.productos_servicios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  referencia text,
  descripcion text not null,
  precio numeric(14,4) not null default 0,
  iva_pct numeric(5,2) not null default 21 check (iva_pct in (0,4,10,21)),
  exento boolean not null default false,
  es_servicio boolean not null default true,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists productos_empresa_idx on public.productos_servicios(empresa_id, lower(descripcion));

create table if not exists public.proyectos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tercero_id uuid,
  nombre text not null,
  descripcion text,
  estado text not null default 'activo' check (estado in ('activo','pausado','cerrado')),
  horas_presupuestadas numeric(10,2),
  tarifa_hora numeric(10,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (tercero_id, empresa_id) references public.terceros(id, empresa_id)
);
create index if not exists proyectos_empresa_idx on public.proyectos(empresa_id, tercero_id);

-- ---------------------------------------------------------------------------
-- 5. SERIES DE NUMERACIÓN (solo las modifica emitir_documento)
-- ---------------------------------------------------------------------------
create table if not exists public.series_numeracion (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tipo public.tipo_documento not null,
  anio integer not null check (anio between 2000 and 2100),
  prefijo text not null,
  ultimo_numero integer not null default 0 check (ultimo_numero >= 0),
  unique (empresa_id, tipo, anio)
);

-- ---------------------------------------------------------------------------
-- 6. DOCUMENTOS (presupuesto · albarán · factura · rectificativa) Y LÍNEAS
-- ---------------------------------------------------------------------------
create table if not exists public.documentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tipo public.tipo_documento not null,
  estado public.estado_documento not null default 'borrador',
  -- numeración (la asigna emitir_documento)
  serie text, anio integer, numero integer, numero_completo text,
  fecha_emision date,
  fecha_vencimiento date,
  -- relaciones
  tercero_id uuid,
  proyecto_id uuid,
  documento_origen_id uuid,       -- cadena presupuesto -> albarán -> factura
  rectifica_a_id uuid,            -- solo rectificativas
  motivo_rectificacion text,
  -- instantánea de datos fiscales al emitir (inmutable)
  emisor_nif text, emisor_nombre text,
  receptor_nif text, receptor_nombre text, receptor_direccion text,
  -- importes (se recalculan desde las líneas mientras sea borrador)
  base_imponible numeric(14,2) not null default 0,
  cuota_iva numeric(14,2) not null default 0,
  recargo_eq numeric(14,2) not null default 0,
  retencion_irpf numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  moneda char(3) not null default 'EUR',
  forma_pago text, iban_cobro text, notas text,
  -- emisión y Veri*factu
  emitido_at timestamptz,
  emitido_por uuid,
  enviado_at timestamptz,
  cadena_seq bigint,
  hash_anterior text,
  hash_actual text,               -- huella SHA-256 (hex mayúsculas)
  huella_registro text,           -- cadena exacta que se hasheó (reproducible)
  fecha_hora_registro text,
  qr_payload text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (tercero_id, empresa_id) references public.terceros(id, empresa_id),
  foreign key (proyecto_id, empresa_id) references public.proyectos(id, empresa_id),
  foreign key (documento_origen_id, empresa_id) references public.documentos(id, empresa_id),
  foreign key (rectifica_a_id, empresa_id) references public.documentos(id, empresa_id),
  constraint doc_emision_coherente check (
    (emitido_at is null and numero_completo is null and estado = 'borrador')
    or (emitido_at is not null and numero_completo is not null)
  ),
  constraint doc_rectificativa_requiere_origen check (tipo <> 'rectificativa' or rectifica_a_id is not null)
);
create unique index if not exists documentos_numero_uq on public.documentos(empresa_id, numero_completo) where numero_completo is not null;
create unique index if not exists documentos_serie_uq on public.documentos(empresa_id, tipo, anio, numero) where numero is not null;
create unique index if not exists documentos_cadena_uq on public.documentos(empresa_id, cadena_seq) where cadena_seq is not null;
create index if not exists documentos_fecha_idx on public.documentos(empresa_id, fecha_emision desc);
create index if not exists documentos_tercero_idx on public.documentos(tercero_id);
create index if not exists documentos_estado_idx on public.documentos(empresa_id, estado, fecha_vencimiento);
create index if not exists documentos_origen_idx on public.documentos(documento_origen_id);
create index if not exists documentos_proyecto_idx on public.documentos(proyecto_id);

create table if not exists public.documento_lineas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  documento_id uuid not null,
  orden integer not null default 0,
  producto_id uuid references public.productos_servicios(id) on delete set null,
  concepto text not null,
  cantidad numeric(14,4) not null default 1,
  precio_unitario numeric(14,4) not null default 0,
  descuento_pct numeric(5,2) not null default 0 check (descuento_pct between 0 and 100),
  iva_pct numeric(5,2) not null default 21 check (iva_pct in (0,4,10,21)),
  exento boolean not null default false,
  recargo_eq_pct numeric(5,2),    -- null = automático según el cliente
  irpf_pct numeric(5,2) not null default 0 check (irpf_pct in (0,1,2,7,15)),
  base numeric(14,2) not null default 0,
  cuota_iva numeric(14,2) not null default 0,
  cuota_recargo numeric(14,2) not null default 0,
  retencion numeric(14,2) not null default 0,
  total_linea numeric(14,2) not null default 0,
  foreign key (documento_id, empresa_id) references public.documentos(id, empresa_id) on delete cascade
);
create index if not exists lineas_doc_idx on public.documento_lineas(documento_id, orden);
create index if not exists lineas_empresa_idx on public.documento_lineas(empresa_id);

-- Cálculo por línea (borrador) + bloqueo si el documento ya está emitido.
create or replace function public.trg_linea_calcular() returns trigger
language plpgsql set search_path = public as $$
declare d record; v_rec boolean := false; v_rec_pct numeric;
begin
  select dc.emitido_at, dc.empresa_id, dc.tercero_id into d from public.documentos dc where dc.id = new.documento_id;
  if not found then raise exception 'Documento inexistente'; end if;
  if d.emitido_at is not null then
    raise exception 'El documento ya está emitido: sus líneas son inmutables (use factura rectificativa)';
  end if;
  new.empresa_id := d.empresa_id;
  if d.tercero_id is not null then
    select t.recargo_equivalencia into v_rec from public.terceros t where t.id = d.tercero_id;
  end if;
  if new.exento then new.iva_pct := 0; end if;
  v_rec_pct := coalesce(new.recargo_eq_pct,
    case when coalesce(v_rec,false) and not new.exento then
      case new.iva_pct when 21 then 5.2 when 10 then 1.4 when 4 then 0.5 else 0 end
    else 0 end);
  new.recargo_eq_pct := v_rec_pct;
  new.base          := round(new.cantidad * new.precio_unitario * (1 - new.descuento_pct/100), 2);
  new.cuota_iva     := case when new.exento then 0 else round(new.base * new.iva_pct/100, 2) end;
  new.cuota_recargo := round(new.base * v_rec_pct/100, 2);
  new.retencion     := round(new.base * new.irpf_pct/100, 2);
  new.total_linea   := new.base + new.cuota_iva + new.cuota_recargo - new.retencion;
  return new;
end $$;

create or replace function public.trg_linea_bloquear_borrado() returns trigger
language plpgsql set search_path = public as $$
declare v_emitido timestamptz;
begin
  select dc.emitido_at into v_emitido from public.documentos dc where dc.id = old.documento_id;
  if v_emitido is not null then
    raise exception 'El documento ya está emitido: sus líneas no se pueden borrar';
  end if;
  return old;
end $$;

create or replace function public.recalcular_totales(p_doc uuid) returns void
language plpgsql set search_path = public as $$
begin
  update public.documentos d set
    base_imponible = coalesce(s.base,0),
    cuota_iva      = coalesce(s.iva,0),
    recargo_eq     = coalesce(s.rec,0),
    retencion_irpf = coalesce(s.ret,0),
    total          = coalesce(s.base,0) + coalesce(s.iva,0) + coalesce(s.rec,0) - coalesce(s.ret,0)
  from (select sum(base) base, sum(cuota_iva) iva, sum(cuota_recargo) rec, sum(retencion) ret
        from public.documento_lineas where documento_id = p_doc) s
  where d.id = p_doc and d.emitido_at is null;
end $$;

create or replace function public.trg_linea_recalcular() returns trigger
language plpgsql set search_path = public as $$
begin
  perform public.recalcular_totales(coalesce(new.documento_id, old.documento_id));
  return null;
end $$;

drop trigger if exists a_linea_calcular on public.documento_lineas;
create trigger a_linea_calcular before insert or update on public.documento_lineas
  for each row execute function public.trg_linea_calcular();
drop trigger if exists a_linea_borrado on public.documento_lineas;
create trigger a_linea_borrado before delete on public.documento_lineas
  for each row execute function public.trg_linea_bloquear_borrado();
drop trigger if exists z_linea_recalcular on public.documento_lineas;
create trigger z_linea_recalcular after insert or update or delete on public.documento_lineas
  for each row execute function public.trg_linea_recalcular();

-- Guardas de documentos: emisión solo vía función, inmutabilidad, sin borrado.
create or replace function public.trg_documento_guarda() returns trigger
language plpgsql set search_path = public as $$
declare v_emitiendo boolean := coalesce(current_setting('app.emitiendo', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_emitiendo and (new.emitido_at is not null or new.numero_completo is not null
       or new.hash_actual is not null or new.cadena_seq is not null or new.estado <> 'borrador') then
      raise exception 'Los documentos nacen en borrador; la emisión solo se hace con emitir_documento()';
    end if;
    return new;
  end if;
  -- UPDATE
  if v_emitiendo then return new; end if;
  if old.emitido_at is null then
    if new.estado <> 'borrador' or new.emitido_at is not null or new.numero is not null or new.numero_completo is not null
       or new.hash_actual is not null or new.hash_anterior is not null or new.cadena_seq is not null or new.qr_payload is not null then
      raise exception 'Solo emitir_documento() puede numerar, emitir o sellar un documento';
    end if;
    return new;
  end if;
  -- ya emitido: solo estado, notas y fecha de envío
  if (to_jsonb(new) - 'estado' - 'notas' - 'enviado_at' - 'updated_at')
     is distinct from (to_jsonb(old) - 'estado' - 'notas' - 'enviado_at' - 'updated_at') then
    raise exception 'Documento emitido: datos fiscales inmutables (use factura rectificativa)';
  end if;
  if new.estado = 'borrador' then raise exception 'Un documento emitido no puede volver a borrador'; end if;
  if new.estado = 'anulada' and old.tipo in ('factura','rectificativa') then
    raise exception 'Las facturas no se anulan: emita una factura rectificativa (R-)';
  end if;
  return new;
end $$;

create or replace function public.trg_documento_bloquear_borrado() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.emitido_at is not null then
    raise exception 'Documento % emitido: no se puede borrar. Emita una factura rectificativa (R-).', old.numero_completo;
  end if;
  return old;
end $$;

create or replace function public.trg_bloquear_truncate() returns trigger
language plpgsql as $$ begin raise exception 'TRUNCATE no permitido en %', tg_table_name; end $$;

drop trigger if exists a_documento_guarda on public.documentos;
create trigger a_documento_guarda before insert or update on public.documentos
  for each row execute function public.trg_documento_guarda();
drop trigger if exists a_documento_borrado on public.documentos;
create trigger a_documento_borrado before delete on public.documentos
  for each row execute function public.trg_documento_bloquear_borrado();
drop trigger if exists a_documento_truncate on public.documentos;
create trigger a_documento_truncate before truncate on public.documentos
  for each statement execute function public.trg_bloquear_truncate();

-- ---------------------------------------------------------------------------
-- 7. EMISIÓN: numeración correlativa sin saltos + hash encadenado Veri*factu
--    Formato de huella según la especificación técnica AEAT (alta de registro):
--    IDEmisorFactura, NumSerieFactura, FechaExpedicionFactura, TipoFactura,
--    CuotaTotal, ImporteTotal, Huella (anterior), FechaHoraHusoGenRegistro.
--    Validar contra la versión vigente de la especificación antes de producción.
-- ---------------------------------------------------------------------------
create or replace function public.emitir_documento(p_doc uuid) returns public.documentos
language plpgsql security definer set search_path = public, extensions as $$
declare
  d public.documentos%rowtype;
  v_anio integer; v_fecha date; v_prefijo text; v_num integer; v_ultima date;
  v_nif text; v_nombre text; r_nif text; r_nombre text; r_dir text; r_dias integer;
  v_prev text; v_seq_prev bigint; v_seq bigint; v_ts text; v_input text; v_hash text; v_tipo_fac text; v_qr text;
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

  -- Fechas no decrecientes dentro de la serie (coherencia con la correlatividad)
  select max(fecha_emision) into v_ultima from public.documentos
   where empresa_id = d.empresa_id and tipo = d.tipo and anio = v_anio and emitido_at is not null;
  if v_ultima is not null and v_fecha < v_ultima then
    raise exception 'La fecha de emisión (%) es anterior a la última de la serie (%)', v_fecha, v_ultima;
  end if;

  -- Numeración correlativa: el UPDATE bloquea la fila de la serie hasta el commit.
  insert into public.series_numeracion(empresa_id, tipo, anio, prefijo)
  values (d.empresa_id, d.tipo, v_anio, public.prefijo_serie(d.tipo))
  on conflict (empresa_id, tipo, anio) do nothing;
  update public.series_numeracion s set ultimo_numero = s.ultimo_numero + 1
   where s.empresa_id = d.empresa_id and s.tipo = d.tipo and s.anio = v_anio
   returning s.prefijo, s.ultimo_numero into v_prefijo, v_num;

  select e.nif, e.razon_social into v_nif, v_nombre from public.empresas e where e.id = d.empresa_id;
  select t.nif, t.nombre, trim(concat_ws(', ', t.direccion, t.cp, t.ciudad)), t.condiciones_pago_dias
    into r_nif, r_nombre, r_dir, r_dias from public.terceros t where t.id = d.tercero_id;

  if d.tipo in ('factura','rectificativa') then
    -- Cadena de huellas por empresa (serializada con bloqueo asesor)
    perform pg_advisory_xact_lock(hashtextextended('cadena:' || d.empresa_id::text, 0));
    select x.hash_actual, x.cadena_seq into v_prev, v_seq_prev from public.documentos x
     where x.empresa_id = d.empresa_id and x.cadena_seq is not null order by x.cadena_seq desc limit 1;
    v_seq := coalesce(v_seq_prev, 0) + 1;
    v_ts := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS') || '+00:00';
    v_tipo_fac := case d.tipo when 'rectificativa' then 'R1' else 'F1' end;
    v_input := 'IDEmisorFactura=' || v_nif
      || '&NumSerieFactura=' || v_prefijo || v_anio || '-' || lpad(v_num::text, 4, '0')
      || '&FechaExpedicionFactura=' || to_char(v_fecha, 'DD-MM-YYYY')
      || '&TipoFactura=' || v_tipo_fac
      || '&CuotaTotal=' || round(d.cuota_iva + d.recargo_eq, 2)::text
      || '&ImporteTotal=' || round(d.total, 2)::text
      || '&Huella=' || coalesce(v_prev, '')
      || '&FechaHoraHusoGenRegistro=' || v_ts;
    v_hash := upper(encode(extensions.digest(v_input, 'sha256'), 'hex'));
    v_qr := 'https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR?nif=' || v_nif
      || '&numserie=' || v_prefijo || v_anio || '-' || lpad(v_num::text, 4, '0')
      || '&fecha=' || to_char(v_fecha, 'DD-MM-YYYY') || '&importe=' || round(d.total, 2)::text;
  end if;

  update public.documentos set
    serie = v_prefijo, anio = v_anio, numero = v_num,
    numero_completo = v_prefijo || v_anio || '-' || lpad(v_num::text, 4, '0'),
    fecha_emision = v_fecha,
    fecha_vencimiento = coalesce(d.fecha_vencimiento, v_fecha + coalesce(r_dias, 30)),
    emisor_nif = v_nif, emisor_nombre = v_nombre,
    receptor_nif = r_nif, receptor_nombre = r_nombre, receptor_direccion = r_dir,
    emitido_at = now(), emitido_por = auth.uid(), estado = 'enviada',
    cadena_seq = v_seq, hash_anterior = v_prev, hash_actual = v_hash,
    huella_registro = v_input, fecha_hora_registro = v_ts, qr_payload = v_qr
  where id = d.id
  returning * into d;
  return d;
end $$;

-- Conversión presupuesto -> albarán -> factura (crea un borrador enlazado).
create or replace function public.convertir_documento(p_origen uuid, p_tipo public.tipo_documento) returns uuid
language plpgsql set search_path = public as $$
declare o public.documentos%rowtype; v_new uuid;
begin
  select * into o from public.documentos where id = p_origen;
  if not found then raise exception 'Documento origen inexistente o sin acceso'; end if;
  if o.emitido_at is null then raise exception 'Emita el documento antes de convertirlo'; end if;
  if not ((o.tipo = 'presupuesto' and p_tipo in ('albaran','factura')) or (o.tipo = 'albaran' and p_tipo = 'factura')) then
    raise exception 'Conversión no permitida: % -> %', o.tipo, p_tipo;
  end if;
  if exists (select 1 from public.documentos h where h.documento_origen_id = o.id and h.tipo = p_tipo and h.estado <> 'anulada') then
    raise exception 'Este documento ya se convirtió en % ', p_tipo;
  end if;
  insert into public.documentos(empresa_id, tipo, tercero_id, proyecto_id, documento_origen_id, moneda, forma_pago, iban_cobro, notas)
  values (o.empresa_id, p_tipo, o.tercero_id, o.proyecto_id, o.id, o.moneda, o.forma_pago, o.iban_cobro, o.notas)
  returning id into v_new;
  insert into public.documento_lineas(empresa_id, documento_id, orden, producto_id, concepto, cantidad, precio_unitario,
                                      descuento_pct, iva_pct, exento, recargo_eq_pct, irpf_pct)
  select o.empresa_id, v_new, orden, producto_id, concepto, cantidad, precio_unitario, descuento_pct, iva_pct, exento, recargo_eq_pct, irpf_pct
    from public.documento_lineas where documento_id = o.id order by orden;
  return v_new;
end $$;

-- ---------------------------------------------------------------------------
-- 8. AUDIT LOG inmutable con hash encadenado
-- ---------------------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  empresa_id uuid not null,
  entidad text not null,
  entidad_id uuid,
  accion text not null check (accion in ('INSERT','UPDATE','DELETE')),
  usuario uuid,
  datos_antes jsonb,
  datos_despues jsonb,
  ip text,
  created_at timestamptz not null default clock_timestamp(),
  hash_anterior text,
  hash text not null
);
create index if not exists audit_empresa_idx on public.audit_log(empresa_id, id desc);
create index if not exists audit_entidad_idx on public.audit_log(entidad, entidad_id);

create or replace function public.trg_audit_log_inmutable() returns trigger
language plpgsql as $$ begin raise exception 'audit_log es de solo añadir (no UPDATE/DELETE/TRUNCATE)'; end $$;
drop trigger if exists a_audit_inmutable on public.audit_log;
create trigger a_audit_inmutable before update or delete on public.audit_log
  for each row execute function public.trg_audit_log_inmutable();
drop trigger if exists a_audit_truncate on public.audit_log;
create trigger a_audit_truncate before truncate on public.audit_log
  for each statement execute function public.trg_audit_log_inmutable();

create or replace function public.trg_auditar() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_emp uuid; v_id uuid; v_prev text; v_ts timestamptz := clock_timestamp(); v_ip text;
  v_antes jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_desp  jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
begin
  v_emp := coalesce(v_desp->>'empresa_id', v_antes->>'empresa_id')::uuid;
  v_id  := coalesce(v_desp->>'id', v_antes->>'id')::uuid;
  begin
    v_ip := nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for';
  exception when others then v_ip := null; end;
  perform pg_advisory_xact_lock(hashtextextended('audit:' || v_emp::text, 0));
  select a.hash into v_prev from public.audit_log a where a.empresa_id = v_emp order by a.id desc limit 1;
  insert into public.audit_log(empresa_id, entidad, entidad_id, accion, usuario, datos_antes, datos_despues, ip, created_at, hash_anterior, hash)
  values (v_emp, tg_table_name, v_id, tg_op, auth.uid(), v_antes, v_desp, v_ip, v_ts, v_prev,
          encode(extensions.digest(coalesce(v_prev,'') || v_emp::text || tg_table_name || coalesce(v_id::text,'') || tg_op
                 || coalesce(v_antes::text,'') || coalesce(v_desp::text,'') || v_ts::text, 'sha256'), 'hex'));
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 9. COBROS
-- ---------------------------------------------------------------------------
create table if not exists public.movimientos_banco (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  cuenta_iban text,
  fecha date not null,
  importe numeric(14,2) not null,
  concepto text,
  referencia text,
  origen text not null default 'csv' check (origen in ('csv','norma43','api','manual')),
  huella_unica text not null,     -- evita importar dos veces el mismo movimiento
  conciliado boolean not null default false,
  conciliado_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, empresa_id),
  unique (empresa_id, huella_unica)
);
create index if not exists mov_banco_fecha_idx on public.movimientos_banco(empresa_id, fecha desc);

create table if not exists public.pagos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  documento_id uuid not null,
  importe numeric(14,2) not null check (importe > 0),
  fecha date not null default current_date,
  medio text not null default 'transferencia' check (medio in ('transferencia','efectivo','tarjeta','domiciliacion','bizum','otro')),
  movimiento_banco_id uuid,
  notas text,
  created_at timestamptz not null default now(),
  foreign key (documento_id, empresa_id) references public.documentos(id, empresa_id),
  foreign key (movimiento_banco_id, empresa_id) references public.movimientos_banco(id, empresa_id)
);
create index if not exists pagos_doc_idx on public.pagos(documento_id);

create or replace function public.trg_pago_validar() returns trigger
language plpgsql set search_path = public as $$
declare d record;
begin
  select dc.empresa_id, dc.tipo, dc.emitido_at into d from public.documentos dc where dc.id = new.documento_id;
  if not found then raise exception 'Documento inexistente'; end if;
  if d.emitido_at is null or d.tipo not in ('factura','rectificativa') then
    raise exception 'Solo se registran cobros sobre facturas emitidas';
  end if;
  new.empresa_id := d.empresa_id;
  return new;
end $$;

create or replace function public.recalcular_estado_cobro(p_doc uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documentos%rowtype; v_cobrado numeric; v_estado public.estado_documento;
begin
  select * into d from public.documentos where id = p_doc;
  if not found or d.emitido_at is null or d.tipo not in ('factura','rectificativa') then return; end if;
  select coalesce(sum(importe),0) into v_cobrado from public.pagos where documento_id = p_doc;
  v_estado := case
    when d.total > 0 and v_cobrado >= d.total then 'pagada'
    when v_cobrado > 0 then 'parcialmente_pagada'
    when d.fecha_vencimiento is not null and d.fecha_vencimiento < current_date then 'vencida'
    else 'enviada' end;
  if v_estado is distinct from d.estado then
    update public.documentos set estado = v_estado where id = p_doc;
  end if;
end $$;

create or replace function public.trg_pago_recalcular() returns trigger
language plpgsql set search_path = public as $$
begin
  perform public.recalcular_estado_cobro(coalesce(new.documento_id, old.documento_id));
  return null;
end $$;

drop trigger if exists a_pago_validar on public.pagos;
create trigger a_pago_validar before insert or update on public.pagos
  for each row execute function public.trg_pago_validar();
drop trigger if exists z_pago_recalcular on public.pagos;
create trigger z_pago_recalcular after insert or update or delete on public.pagos
  for each row execute function public.trg_pago_recalcular();

-- Marca como vencidas las facturas enviadas con vencimiento pasado (cron / Edge Function).
create or replace function public.marcar_vencidas(p_empresa uuid) returns integer
language plpgsql set search_path = public as $$
declare n integer;
begin
  if not public.es_miembro(p_empresa) then raise exception 'Sin permiso'; end if;
  update public.documentos set estado = 'vencida'
   where empresa_id = p_empresa and tipo in ('factura','rectificativa') and estado = 'enviada'
     and fecha_vencimiento < current_date;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace view public.v_cobros_pendientes with (security_invoker = true) as
select d.id, d.empresa_id, d.numero_completo, d.tercero_id, d.receptor_nombre, d.fecha_emision, d.fecha_vencimiento,
       d.total, coalesce(p.cobrado,0) as cobrado, d.total - coalesce(p.cobrado,0) as pendiente,
       d.estado, (d.fecha_vencimiento < current_date) as vencida,
       greatest(current_date - d.fecha_vencimiento, 0) as dias_vencida
  from public.documentos d
  left join (select documento_id, sum(importe) cobrado from public.pagos group by documento_id) p on p.documento_id = d.id
 where d.tipo in ('factura','rectificativa') and d.emitido_at is not null
   and d.total - coalesce(p.cobrado,0) > 0;

-- ---------------------------------------------------------------------------
-- 10. GASTOS (OCR) Y CONCILIACIÓN
-- ---------------------------------------------------------------------------
create table if not exists public.gastos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tercero_id uuid,
  proveedor_nombre text, proveedor_nif text,
  fecha date not null,
  numero_factura text,
  concepto text,
  base_imponible numeric(14,2) not null default 0,
  cuota_iva numeric(14,2) not null default 0,
  recargo_eq numeric(14,2) not null default 0,
  retencion_irpf numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  categoria public.categoria_gasto not null default 'otros',
  deducible_pct numeric(5,2) not null default 100 check (deducible_pct between 0 and 100),
  archivo_path text,
  ocr_json jsonb, ocr_modelo text, ocr_confianza numeric(4,3),
  validado boolean not null default false,
  validado_por uuid, validado_at timestamptz,
  notas text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (tercero_id, empresa_id) references public.terceros(id, empresa_id)
);
create unique index if not exists gastos_dup_uq on public.gastos(empresa_id, upper(proveedor_nif), numero_factura)
  where proveedor_nif is not null and numero_factura is not null;
create index if not exists gastos_fecha_idx on public.gastos(empresa_id, fecha desc);
create index if not exists gastos_categoria_idx on public.gastos(empresa_id, categoria);

create table if not exists public.gastos_iva (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  gasto_id uuid not null,
  iva_pct numeric(5,2) not null check (iva_pct in (0,4,10,21)),
  base numeric(14,2) not null,
  cuota numeric(14,2) not null,
  foreign key (gasto_id, empresa_id) references public.gastos(id, empresa_id) on delete cascade
);
create index if not exists gastos_iva_gasto_idx on public.gastos_iva(gasto_id);

create or replace function public.trg_gasto_iva_empresa() returns trigger
language plpgsql set search_path = public as $$
begin
  select g.empresa_id into new.empresa_id from public.gastos g where g.id = new.gasto_id;
  return new;
end $$;
drop trigger if exists a_gasto_iva_empresa on public.gastos_iva;
create trigger a_gasto_iva_empresa before insert or update on public.gastos_iva
  for each row execute function public.trg_gasto_iva_empresa();

create or replace function public.trg_gasto_validado() returns trigger
language plpgsql as $$
begin
  if new.validado and (tg_op = 'INSERT' or not old.validado) then
    new.validado_por := auth.uid(); new.validado_at := now();
  end if;
  return new;
end $$;
drop trigger if exists a_gasto_validado on public.gastos;
create trigger a_gasto_validado before insert or update on public.gastos
  for each row execute function public.trg_gasto_validado();

create table if not exists public.reglas_conciliacion (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  patron text not null,                -- texto a buscar en el concepto bancario
  tercero_id uuid,
  categoria public.categoria_gasto,
  activo boolean not null default true,
  foreign key (tercero_id, empresa_id) references public.terceros(id, empresa_id)
);

-- Sugerencias de conciliación por importe + fecha + concepto (no concilia: propone).
create or replace function public.sugerir_conciliacion(p_empresa uuid, p_dias integer default 20)
returns table (movimiento_id uuid, documento_id uuid, gasto_id uuid, score integer, motivo text)
language sql stable set search_path = public as $$
  select m.id, v.id, null::uuid,
         (case when abs(m.importe - v.pendiente) < 0.01 then 60 else 0 end
          + case when abs(m.fecha - coalesce(v.fecha_vencimiento, v.fecha_emision)) <= p_dias then 20 else 0 end
          + case when m.concepto ilike '%' || v.numero_completo || '%'
                   or (v.receptor_nombre is not null and m.concepto ilike '%' || split_part(v.receptor_nombre,' ',1) || '%') then 20 else 0 end),
         'cobro de factura ' || v.numero_completo
    from public.movimientos_banco m
    join public.v_cobros_pendientes v on v.empresa_id = m.empresa_id and abs(m.importe - v.pendiente) < 0.01
   where m.empresa_id = p_empresa and m.importe > 0 and not m.conciliado
  union all
  select m.id, null::uuid, g.id,
         (60 + case when abs(m.fecha - g.fecha) <= p_dias then 20 else 0 end
             + case when g.proveedor_nombre is not null and m.concepto ilike '%' || split_part(g.proveedor_nombre,' ',1) || '%' then 20 else 0 end),
         'pago de gasto ' || coalesce(g.numero_factura, g.id::text)
    from public.movimientos_banco m
    join public.gastos g on g.empresa_id = m.empresa_id and abs(abs(m.importe) - g.total) < 0.01
   where m.empresa_id = p_empresa and m.importe < 0 and not m.conciliado
     and not exists (select 1 from public.pagos p where p.movimiento_banco_id = m.id)
$$;

-- ---------------------------------------------------------------------------
-- 11. CRM, TAREAS Y CONTROL HORARIO
-- ---------------------------------------------------------------------------
create table if not exists public.tareas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  proyecto_id uuid, tercero_id uuid,
  titulo text not null, descripcion text,
  estado public.estado_tarea not null default 'pendiente',
  prioridad smallint not null default 2 check (prioridad between 1 and 3),
  vencimiento date,
  asignada_a uuid references auth.users(id) on delete set null,
  orden numeric not null default 0,         -- posición en el tablero Kanban
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (proyecto_id, empresa_id) references public.proyectos(id, empresa_id),
  foreign key (tercero_id, empresa_id) references public.terceros(id, empresa_id)
);
create index if not exists tareas_tablero_idx on public.tareas(empresa_id, estado, orden);

create table if not exists public.registros_tiempo (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  proyecto_id uuid, tercero_id uuid, tarea_id uuid,
  descripcion text,
  inicio timestamptz not null default now(),
  fin timestamptz,
  minutos integer check (minutos is null or minutos >= 0),
  facturable boolean not null default true,
  tarifa_hora numeric(10,2),
  facturado_en_documento_id uuid,
  created_at timestamptz not null default now(),
  check (fin is null or fin >= inicio),
  foreign key (proyecto_id, empresa_id) references public.proyectos(id, empresa_id),
  foreign key (tercero_id, empresa_id) references public.terceros(id, empresa_id),
  foreign key (tarea_id, empresa_id) references public.tareas(id, empresa_id),
  foreign key (facturado_en_documento_id, empresa_id) references public.documentos(id, empresa_id)
);
-- Un único cronómetro abierto por usuario.
create unique index if not exists tiempo_un_cronometro_uq on public.registros_tiempo(user_id) where fin is null;
create index if not exists tiempo_empresa_idx on public.registros_tiempo(empresa_id, inicio desc);

create or replace function public.trg_tiempo_minutos() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.facturado_en_documento_id is not null
     and (new.inicio, new.fin, new.minutos, new.tarifa_hora) is distinct from (old.inicio, old.fin, old.minutos, old.tarifa_hora) then
    raise exception 'Registro ya facturado: no se puede modificar';
  end if;
  if new.fin is not null and (new.minutos is null or tg_op = 'UPDATE' and new.fin is distinct from old.fin) then
    new.minutos := greatest(1, round(extract(epoch from (new.fin - new.inicio)) / 60)::int);
  end if;
  return new;
end $$;
drop trigger if exists a_tiempo_minutos on public.registros_tiempo;
create trigger a_tiempo_minutos before insert or update on public.registros_tiempo
  for each row execute function public.trg_tiempo_minutos();

-- Pasa horas no facturadas a líneas de un documento en borrador.
create or replace function public.facturar_horas(p_documento uuid, p_registros uuid[], p_iva numeric default 21)
returns integer
language plpgsql set search_path = public as $$
declare d public.documentos%rowtype; r record; n integer := 0; v_orden integer;
begin
  select * into d from public.documentos where id = p_documento;
  if not found then raise exception 'Documento inexistente o sin acceso'; end if;
  if d.emitido_at is not null then raise exception 'Solo se facturan horas sobre documentos en borrador'; end if;
  select coalesce(max(orden),0) into v_orden from public.documento_lineas where documento_id = d.id;
  for r in select * from public.registros_tiempo
            where id = any(p_registros) and empresa_id = d.empresa_id and facturable
              and facturado_en_documento_id is null and fin is not null
            order by inicio loop
    v_orden := v_orden + 1;
    insert into public.documento_lineas(empresa_id, documento_id, orden, concepto, cantidad, precio_unitario, iva_pct)
    values (d.empresa_id, d.id, v_orden,
            coalesce(r.descripcion, 'Horas de trabajo') || ' (' || to_char(r.inicio, 'DD-MM-YYYY') || ')',
            round(r.minutos / 60.0, 2), coalesce(r.tarifa_hora, 0), p_iva);
    update public.registros_tiempo set facturado_en_documento_id = d.id where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 12. FISCAL: modelos 303 · 130 · 111 · 347 (borradores; security invoker => RLS)
-- ---------------------------------------------------------------------------
create or replace function public.modelo_303(p_empresa uuid, p_anio integer, p_trim integer)
returns table (concepto text, tipo_pct numeric, base numeric, cuota numeric)
language sql stable set search_path = public as $$
  with r as (select make_date(p_anio, (p_trim-1)*3+1, 1) as d1, (make_date(p_anio, (p_trim-1)*3+1, 1) + interval '3 months')::date as d2),
  dev as (
    select l.iva_pct, sum(l.base) base, sum(l.cuota_iva) cuota, sum(l.cuota_recargo) recargo
      from public.documento_lineas l join public.documentos d on d.id = l.documento_id, r
     where d.empresa_id = p_empresa and d.tipo in ('factura','rectificativa') and d.emitido_at is not null
       and d.fecha_emision >= r.d1 and d.fecha_emision < r.d2
     group by l.iva_pct),
  sop as (
    select gi.iva_pct, sum(gi.base * g.deducible_pct/100) base, sum(gi.cuota * g.deducible_pct/100) cuota
      from public.gastos_iva gi join public.gastos g on g.id = gi.gasto_id, r
     where g.empresa_id = p_empresa and g.validado and g.fecha >= r.d1 and g.fecha < r.d2
     group by gi.iva_pct)
  select 'iva_devengado'::text, iva_pct, base, cuota from dev
  union all select 'recargo_equivalencia', null, null, sum(recargo) from dev
  union all select 'iva_soportado_deducible', iva_pct, base, cuota from sop
  union all select 'resultado_303', null, null,
         coalesce((select sum(cuota + recargo) from dev),0) - coalesce((select sum(cuota) from sop),0)
$$;

create or replace function public.modelo_130(p_empresa uuid, p_anio integer, p_trim integer, p_pagos_anteriores numeric default 0)
returns table (ingresos numeric, gastos_deducibles numeric, rendimiento_neto numeric, fraccionado_20 numeric,
               retenciones_soportadas numeric, pagos_anteriores numeric, a_ingresar numeric)
language sql stable set search_path = public as $$
  with r as (select make_date(p_anio,1,1) d1, (make_date(p_anio, p_trim*3, 1) + interval '1 month')::date d2),
  i as (select coalesce(sum(d.base_imponible),0) v, coalesce(sum(d.retencion_irpf),0) ret
          from public.documentos d, r where d.empresa_id = p_empresa and d.tipo in ('factura','rectificativa')
           and d.emitido_at is not null and d.fecha_emision >= r.d1 and d.fecha_emision < r.d2),
  g as (select coalesce(sum(x.base_imponible * x.deducible_pct/100),0) v
          from public.gastos x, r where x.empresa_id = p_empresa and x.validado and x.fecha >= r.d1 and x.fecha < r.d2)
  select i.v, g.v, i.v - g.v, round(greatest(i.v - g.v, 0) * 0.20, 2), i.ret, p_pagos_anteriores,
         round(greatest(i.v - g.v, 0) * 0.20, 2) - i.ret - p_pagos_anteriores
    from i, g
$$;

create or replace function public.modelo_111(p_empresa uuid, p_anio integer, p_trim integer)
returns table (perceptores bigint, importe_percepciones numeric, retenciones numeric)
language sql stable set search_path = public as $$
  select count(distinct upper(g.proveedor_nif)), coalesce(sum(g.base_imponible),0), coalesce(sum(g.retencion_irpf),0)
    from public.gastos g
   where g.empresa_id = p_empresa and g.validado and g.retencion_irpf > 0
     and extract(year from g.fecha) = p_anio and extract(quarter from g.fecha) = p_trim
$$;

create or replace function public.modelo_347(p_empresa uuid, p_anio integer)
returns table (clave text, nif text, nombre text, t1 numeric, t2 numeric, t3 numeric, t4 numeric, total numeric)
language sql stable set search_path = public as $$
  select 'B'::text, coalesce(d.receptor_nif,''), max(d.receptor_nombre),
         sum(d.total) filter (where extract(quarter from d.fecha_emision) = 1),
         sum(d.total) filter (where extract(quarter from d.fecha_emision) = 2),
         sum(d.total) filter (where extract(quarter from d.fecha_emision) = 3),
         sum(d.total) filter (where extract(quarter from d.fecha_emision) = 4), sum(d.total)
    from public.documentos d
   where d.empresa_id = p_empresa and d.tipo in ('factura','rectificativa') and d.emitido_at is not null
     and extract(year from d.fecha_emision) = p_anio
   group by coalesce(d.receptor_nif,'') having sum(d.total) > 3005.06
  union all
  select 'A', coalesce(g.proveedor_nif,''), max(g.proveedor_nombre),
         sum(g.total) filter (where extract(quarter from g.fecha) = 1),
         sum(g.total) filter (where extract(quarter from g.fecha) = 2),
         sum(g.total) filter (where extract(quarter from g.fecha) = 3),
         sum(g.total) filter (where extract(quarter from g.fecha) = 4), sum(g.total)
    from public.gastos g
   where g.empresa_id = p_empresa and g.validado and extract(year from g.fecha) = p_anio
   group by coalesce(g.proveedor_nif,'') having sum(g.total) > 3005.06
$$;

-- Alerta 347: terceros que superan (o se acercan al 80 % de) 3.005,06 € en el año en curso.
create or replace view public.v_alerta_347 with (security_invoker = true) as
select empresa_id, 'ventas'::text as origen, coalesce(receptor_nif,'') as nif, max(receptor_nombre) as nombre,
       sum(total) as acumulado, 3005.06 as umbral, sum(total) > 3005.06 as supera, sum(total) > 3005.06*0.8 as cerca
  from public.documentos
 where tipo in ('factura','rectificativa') and emitido_at is not null
   and extract(year from fecha_emision) = extract(year from current_date)
 group by empresa_id, coalesce(receptor_nif,'')
having sum(total) > 3005.06*0.8
union all
select empresa_id, 'compras', coalesce(proveedor_nif,''), max(proveedor_nombre), sum(total), 3005.06,
       sum(total) > 3005.06, sum(total) > 3005.06*0.8
  from public.gastos
 where validado and extract(year from fecha) = extract(year from current_date)
 group by empresa_id, coalesce(proveedor_nif,'')
having sum(total) > 3005.06*0.8;

-- Vista 360° de cliente: facturado, cobrado, pendiente y horas.
create or replace view public.v_cliente_360 with (security_invoker = true) as
select t.id as tercero_id, t.empresa_id, t.nombre,
       coalesce(f.facturado,0) as facturado, coalesce(f.cobrado,0) as cobrado,
       coalesce(f.facturado,0) - coalesce(f.cobrado,0) as pendiente,
       coalesce(h.horas,0) as horas, coalesce(h.horas_sin_facturar,0) as horas_sin_facturar
  from public.terceros t
  left join (select d.tercero_id, sum(d.base_imponible) facturado,
                    sum(coalesce(p.cobrado,0)) cobrado
               from public.documentos d
               left join (select documento_id, sum(importe) cobrado from public.pagos group by documento_id) p on p.documento_id = d.id
              where d.tipo in ('factura','rectificativa') and d.emitido_at is not null group by d.tercero_id) f on f.tercero_id = t.id
  left join (select tercero_id, sum(minutos)/60.0 horas,
                    sum(minutos) filter (where facturable and facturado_en_documento_id is null)/60.0 horas_sin_facturar
               from public.registros_tiempo where fin is not null group by tercero_id) h on h.tercero_id = t.id;

-- ---------------------------------------------------------------------------
-- 13. TRIGGERS COMUNES (updated_at, auditoría)
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['empresas','terceros','productos_servicios','proyectos','tareas','documentos','gastos'] loop
    execute format('drop trigger if exists z_updated_at on public.%I', t);
    execute format('create trigger z_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
  foreach t in array array['documentos','documento_lineas','terceros','pagos','gastos'] loop
    execute format('drop trigger if exists z_auditar on public.%I', t);
    execute format('create trigger z_auditar after insert or update or delete on public.%I for each row execute function public.trg_auditar()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 14. RLS (políticas explícitas por operación; nunca USING (true))
-- ---------------------------------------------------------------------------
alter table public.empresas enable row level security;
alter table public.miembros enable row level security;
alter table public.series_numeracion enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists empresas_select on public.empresas;
create policy empresas_select on public.empresas for select to authenticated using (public.es_miembro(id));
drop policy if exists empresas_update on public.empresas;
create policy empresas_update on public.empresas for update to authenticated using (public.es_admin(id)) with check (public.es_admin(id));
drop policy if exists empresas_delete on public.empresas;
create policy empresas_delete on public.empresas for delete to authenticated using (public.rol_en(id) = 'owner');
-- (sin policy de INSERT: las empresas se crean con crear_empresa())

drop policy if exists miembros_select on public.miembros;
create policy miembros_select on public.miembros for select to authenticated using (public.es_miembro(empresa_id));
drop policy if exists miembros_insert on public.miembros;
create policy miembros_insert on public.miembros for insert to authenticated with check (public.es_admin(empresa_id));
drop policy if exists miembros_update on public.miembros;
create policy miembros_update on public.miembros for update to authenticated using (public.es_admin(empresa_id)) with check (public.es_admin(empresa_id));
drop policy if exists miembros_delete on public.miembros;
create policy miembros_delete on public.miembros for delete to authenticated using (public.es_admin(empresa_id));

drop policy if exists series_select on public.series_numeracion;
create policy series_select on public.series_numeracion for select to authenticated using (public.es_miembro(empresa_id));
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated using (public.es_miembro(empresa_id));

do $$
declare t text; borrado_miembro text[] := array['tareas','registros_tiempo'];
begin
  foreach t in array array['terceros','productos_servicios','proyectos','tareas','registros_tiempo','documentos',
                           'documento_lineas','pagos','gastos','gastos_iva','movimientos_banco','reglas_conciliacion'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.es_miembro(empresa_id))', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.es_miembro(empresa_id))', t||'_insert', t);
    execute format('drop policy if exists %I on public.%I', t||'_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.es_miembro(empresa_id)) with check (public.es_miembro(empresa_id))', t||'_update', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete', t);
    if t = any(borrado_miembro) then
      execute format('create policy %I on public.%I for delete to authenticated using (public.es_miembro(empresa_id))', t||'_delete', t);
    else
      execute format('create policy %I on public.%I for delete to authenticated using (public.es_admin(empresa_id))', t||'_delete', t);
    end if;
  end loop;
end $$;

-- Permisos: nada para anon; audit_log y series solo lectura para usuarios.
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on public.audit_log from authenticated;
revoke insert, update, delete, truncate on public.series_numeracion from authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.es_miembro(uuid), public.rol_en(uuid), public.es_admin(uuid),
  public.crear_empresa(text, text, public.regimen_fiscal, text, text, text, text, text, text),
  public.emitir_documento(uuid), public.convertir_documento(uuid, public.tipo_documento),
  public.marcar_vencidas(uuid), public.facturar_horas(uuid, uuid[], numeric),
  public.recalcular_estado_cobro(uuid), public.sugerir_conciliacion(uuid, integer),
  public.modelo_303(uuid, integer, integer), public.modelo_130(uuid, integer, integer, numeric),
  public.modelo_111(uuid, integer, integer), public.modelo_347(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 15. STORAGE: buckets privados tickets / logos / pdfs (ruta: <empresa_id>/...)
-- ---------------------------------------------------------------------------
create or replace function public.es_miembro_ruta(p_ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when split_part(p_ruta, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
              then public.es_miembro(split_part(p_ruta, '/', 1)::uuid) else false end
$$;
revoke execute on function public.es_miembro_ruta(text) from public, anon;
grant execute on function public.es_miembro_ruta(text) to authenticated;

do $$
declare b text;
begin
  if to_regclass('storage.objects') is null then
    raise notice 'Esquema storage no disponible: se omiten buckets y políticas';
    return;
  end if;
  insert into storage.buckets(id, name, public, file_size_limit)
  values ('tickets','tickets',false,10485760), ('logos','logos',false,2097152), ('pdfs','pdfs',false,10485760)
  on conflict (id) do nothing;
  foreach b in array array['tickets','logos','pdfs'] loop
    execute format('drop policy if exists %I on storage.objects', b||'_select');
    execute format('create policy %I on storage.objects for select to authenticated using (bucket_id = %L and public.es_miembro_ruta(name))', b||'_select', b);
    execute format('drop policy if exists %I on storage.objects', b||'_insert');
    execute format('create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and public.es_miembro_ruta(name))', b||'_insert', b);
    execute format('drop policy if exists %I on storage.objects', b||'_update');
    execute format('create policy %I on storage.objects for update to authenticated using (bucket_id = %L and public.es_miembro_ruta(name)) with check (bucket_id = %L and public.es_miembro_ruta(name))', b||'_update', b, b);
    execute format('drop policy if exists %I on storage.objects', b||'_delete');
    execute format('create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and public.es_miembro_ruta(name))', b||'_delete', b);
  end loop;
end $$;
