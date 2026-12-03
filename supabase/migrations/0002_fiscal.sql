-- LOPS ERP · Migración 0002 · módulo fiscal español (036/037, IAE, regla 70 %, firma de presupuestos,
-- ticket vs factura, límite de efectivo, bienes de inversión, libros registro).

do $$ begin create type public.regimen_ss as enum ('reta','pluriactividad','tarifa_plana'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_epigrafe as enum ('profesional','empresarial','agricola','ganadera'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_operacion as enum ('general','exento','intracomunitaria_roi','inversion_sujeto_pasivo','no_sujeto'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_doc_gasto as enum ('factura_completa','ticket_simplificado','otro'); exception when duplicate_object then null; end $$;
do $$ begin create type public.metodo_pago as enum ('efectivo','tarjeta','transferencia','domiciliacion','bizum','otro'); exception when duplicate_object then null; end $$;
do $$ begin create type public.tipo_retencion as enum ('ninguna','profesional','alquiler','trabajo'); exception when duplicate_object then null; end $$;
alter type public.categoria_gasto add value if not exists 'dietas';
alter type public.categoria_gasto add value if not exists 'kilometraje';

-- Perfil fiscal (datos censales 036/037 y Seguridad Social)
create table if not exists public.perfil_fiscal (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  nombre_fiscal text, nif text, domicilio_fiscal text, iban text,
  regimen_ss public.regimen_ss not null default 'reta',
  tarifa_plana boolean not null default false,
  base_cotizacion numeric(10,2),
  cuota_mensual_reta numeric(10,2) not null default 0,
  fecha_alta_censal date,
  fecha_alta_actividad date,
  estimacion_irpf text not null default 'directa_simplificada' check (estimacion_irpf in ('directa_simplificada','directa_normal')),
  regimen_iva text not null default 'general' check (regimen_iva in ('general','recargo_equivalencia','simplificado','exento')),
  gastos_dificil_justificacion boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.epigrafes_iae (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  codigo text not null,
  descripcion text not null,
  tipo public.tipo_epigrafe not null default 'profesional',
  retencion_pct numeric(4,2) not null default 15 check (retencion_pct in (0,1,2,7,15)),
  fecha_alta date,
  fecha_baja date,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, empresa_id),
  unique (empresa_id, codigo)
);

create table if not exists public.cuotas_autonomo (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  periodo date not null check (extract(day from periodo) = 1),
  importe numeric(10,2) not null check (importe >= 0),
  pagada boolean not null default false,
  fecha_pago date,
  notas text,
  unique (empresa_id, periodo)
);

-- Vinculación a epígrafes y tipo de operación por línea
alter table public.productos_servicios add column if not exists epigrafe_id uuid;
alter table public.productos_servicios add constraint fk_prod_epigrafe foreign key (epigrafe_id, empresa_id) references public.epigrafes_iae(id, empresa_id);
alter table public.documento_lineas add column if not exists epigrafe_id uuid;
alter table public.documento_lineas add column if not exists tipo_operacion public.tipo_operacion not null default 'general';
alter table public.documento_lineas add constraint fk_linea_epigrafe foreign key (epigrafe_id, empresa_id) references public.epigrafes_iae(id, empresa_id);

-- Gastos: factura completa vs ticket, método de pago, afección, retenciones, justificación
alter table public.gastos
  add column if not exists tipo_documento public.tipo_doc_gasto not null default 'factura_completa',
  add column if not exists metodo_pago public.metodo_pago not null default 'transferencia',
  add column if not exists nif_receptor_presente boolean not null default true,
  add column if not exists iva_deducible boolean not null default true,
  add column if not exists afecto_actividad boolean not null default true,
  add column if not exists epigrafe_id uuid,
  add column if not exists tipo_retencion public.tipo_retencion not null default 'ninguna',
  add column if not exists justificacion text,
  add column if not exists es_bien_inversion boolean not null default false,
  add column if not exists pdf_paginas integer;
alter table public.gastos add constraint fk_gasto_epigrafe foreign key (epigrafe_id, empresa_id) references public.epigrafes_iae(id, empresa_id);

create or replace function public.trg_gasto_reglas() returns trigger
language plpgsql set search_path = public as $$
begin
  if not new.nif_receptor_presente then new.tipo_documento := 'ticket_simplificado'; end if;
  if new.tipo_documento = 'ticket_simplificado' then new.iva_deducible := false; end if;
  if new.metodo_pago = 'efectivo' and new.total >= 1000 then
    raise exception 'Pago en efectivo de % € (límite legal: menos de 1.000 €). Registre otro medio de pago.', new.total;
  end if;
  if new.categoria::text in ('dietas','kilometraje') and coalesce(trim(new.justificacion),'') = '' then
    raise exception 'Los gastos de dietas o kilometraje exigen justificación (motivo, lugar y fecha)';
  end if;
  if new.categoria::text = 'equipos' and new.base_imponible > 3005.06 then new.es_bien_inversion := true; end if;
  return new;
end $$;
drop trigger if exists b_gasto_reglas on public.gastos;
create trigger b_gasto_reglas before insert or update on public.gastos
  for each row execute function public.trg_gasto_reglas();

create or replace function public.trg_pago_efectivo() returns trigger
language plpgsql as $$
begin
  if new.medio = 'efectivo' and new.importe >= 1000 then
    raise exception 'Cobro en efectivo de % € (límite legal: menos de 1.000 €).', new.importe;
  end if;
  return new;
end $$;
drop trigger if exists b_pago_efectivo on public.pagos;
create trigger b_pago_efectivo before insert or update on public.pagos
  for each row execute function public.trg_pago_efectivo();

create table if not exists public.bienes_inversion (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  gasto_id uuid,
  descripcion text not null,
  fecha_adquisicion date not null,
  valor_adquisicion numeric(14,2) not null check (valor_adquisicion > 0),
  valor_residual numeric(14,2) not null default 0,
  vida_util_anios integer not null check (vida_util_anios between 1 and 50),
  coef_amortizacion_pct numeric(5,2),
  metodo text not null default 'lineal' check (metodo = 'lineal'),
  iva_soportado numeric(14,2) not null default 0,
  nif_proveedor text, numero_factura text,
  fecha_baja date,
  created_at timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (gasto_id, empresa_id) references public.gastos(id, empresa_id)
);

-- Firma digital de presupuestos con enlace público por token
create table if not exists public.enlaces_firma (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  documento_id uuid not null,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  expira_at timestamptz not null default now() + interval '30 days',
  estado text not null default 'pendiente' check (estado in ('pendiente','aceptado','rechazado')),
  respondido_at timestamptz,
  firmante_nombre text, firmante_nif text, firma_data text,
  ip text, user_agent text, evidencia_hash text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (documento_id, empresa_id) references public.documentos(id, empresa_id)
);
create index if not exists enlaces_doc_idx on public.enlaces_firma(documento_id);

create or replace function public.crear_enlace_firma(p_doc uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare d public.documentos%rowtype; v_token text;
begin
  select * into d from public.documentos where id = p_doc;
  if not found or not public.es_miembro(d.empresa_id) then raise exception 'Documento inexistente o sin permiso'; end if;
  if d.tipo <> 'presupuesto' or d.emitido_at is null then raise exception 'Solo se firman presupuestos ya emitidos'; end if;
  insert into public.enlaces_firma(empresa_id, documento_id) values (d.empresa_id, d.id) returning token into v_token;
  return v_token;
end $$;

create or replace function public.presupuesto_publico(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.enlaces_firma%rowtype; d public.documentos%rowtype;
begin
  select * into e from public.enlaces_firma where token = p_token;
  if not found then return jsonb_build_object('error', 'no_encontrado'); end if;
  select * into d from public.documentos where id = e.documento_id;
  return jsonb_build_object(
    'estado', e.estado, 'expirado', now() > e.expira_at, 'respondido_at', e.respondido_at,
    'documento', jsonb_build_object('numero', d.numero_completo, 'fecha', d.fecha_emision,
       'emisor', d.emisor_nombre, 'emisor_nif', d.emisor_nif, 'cliente', d.receptor_nombre,
       'base', d.base_imponible, 'iva', d.cuota_iva, 'recargo', d.recargo_eq, 'retencion', d.retencion_irpf,
       'total', d.total, 'notas', d.notas),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('concepto', l.concepto, 'cantidad', l.cantidad,
       'precio', l.precio_unitario, 'descuento', l.descuento_pct, 'iva', l.iva_pct, 'total', l.total_linea) order by l.orden)
       from public.documento_lineas l where l.documento_id = d.id), '[]'::jsonb));
end $$;

create or replace function public.responder_presupuesto(p_token text, p_aceptar boolean, p_nombre text, p_nif text,
                                                        p_firma text, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e public.enlaces_firma%rowtype; v_ts timestamptz := now();
begin
  select * into e from public.enlaces_firma where token = p_token for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_encontrado'); end if;
  if e.estado <> 'pendiente' then return jsonb_build_object('ok', false, 'error', 'ya_respondido'); end if;
  if v_ts > e.expira_at then return jsonb_build_object('ok', false, 'error', 'expirado'); end if;
  if coalesce(trim(p_nombre),'') = '' then return jsonb_build_object('ok', false, 'error', 'nombre_obligatorio'); end if;
  if p_aceptar and coalesce(p_firma,'') = '' then return jsonb_build_object('ok', false, 'error', 'firma_obligatoria'); end if;
  update public.enlaces_firma set
    estado = case when p_aceptar then 'aceptado' else 'rechazado' end,
    respondido_at = v_ts, firmante_nombre = trim(p_nombre), firmante_nif = upper(trim(p_nif)),
    firma_data = case when p_aceptar then p_firma end, ip = p_ip, user_agent = left(p_ua, 300),
    evidencia_hash = encode(extensions.digest(p_token || trim(p_nombre) || coalesce(p_nif,'') || v_ts::text || coalesce(p_firma,'') || coalesce(p_ip,''), 'sha256'), 'hex')
  where id = e.id;
  update public.documentos set estado = (case when p_aceptar then 'aceptada' else 'rechazada' end)::public.estado_documento where id = e.documento_id;
  return jsonb_build_object('ok', true, 'estado', case when p_aceptar then 'aceptado' else 'rechazado' end);
end $$;

-- Líneas: tipos de operación (ROI, inversión del sujeto pasivo, exento, no sujeto) → IVA 0
create or replace function public.trg_linea_calcular() returns trigger
language plpgsql set search_path = public as $$
declare d record; v_rec boolean := false; v_rec_pct numeric; v_sin_iva boolean;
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
  v_sin_iva := new.exento or new.tipo_operacion <> 'general';
  if v_sin_iva then new.iva_pct := 0; end if;
  v_rec_pct := case when v_sin_iva then 0 else coalesce(new.recargo_eq_pct,
    case when coalesce(v_rec,false) then
      case new.iva_pct when 21 then 5.2 when 10 then 1.4 when 4 then 0.5 else 0 end
    else 0 end) end;
  new.recargo_eq_pct := v_rec_pct;
  new.base          := round(new.cantidad * new.precio_unitario * (1 - new.descuento_pct/100), 2);
  new.cuota_iva     := case when v_sin_iva then 0 else round(new.base * new.iva_pct/100, 2) end;
  new.cuota_recargo := round(new.base * v_rec_pct/100, 2);
  new.retencion     := round(new.base * new.irpf_pct/100, 2);
  new.total_linea   := new.base + new.cuota_iva + new.cuota_recargo - new.retencion;
  return new;
end $$;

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
  insert into public.documento_lineas(empresa_id, documento_id, orden, producto_id, epigrafe_id, concepto, cantidad, precio_unitario,
                                      descuento_pct, iva_pct, exento, tipo_operacion, recargo_eq_pct, irpf_pct)
  select o.empresa_id, v_new, orden, producto_id, epigrafe_id, concepto, cantidad, precio_unitario, descuento_pct, iva_pct, exento,
         tipo_operacion, recargo_eq_pct, irpf_pct
    from public.documento_lineas where documento_id = o.id order by orden;
  return v_new;
end $$;

-- Series configurables (solo mientras no haya documentos emitidos en esa serie)
create or replace function public.configurar_serie(p_empresa uuid, p_tipo public.tipo_documento, p_prefijo text, p_anio integer default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_anio integer := coalesce(p_anio, extract(year from current_date)::int);
begin
  if not public.es_admin(p_empresa) then raise exception 'Sin permiso'; end if;
  if p_prefijo !~ '^[A-Z0-9]{1,6}-$' then raise exception 'Prefijo inválido (ejemplo: FA-)'; end if;
  if exists (select 1 from public.series_numeracion where empresa_id = p_empresa and tipo = p_tipo and anio = v_anio and ultimo_numero > 0) then
    raise exception 'La serie % ya tiene documentos emitidos en %', p_tipo, v_anio;
  end if;
  insert into public.series_numeracion(empresa_id, tipo, anio, prefijo) values (p_empresa, p_tipo, v_anio, p_prefijo)
  on conflict (empresa_id, tipo, anio) do update set prefijo = excluded.prefijo;
end $$;

-- Retención sugerida por epígrafe (15 % general, 7 % nuevos autónomos año de alta + 2 siguientes, 1/2 % agrícola, 0 % empresarial)
create or replace function public.retencion_sugerida(p_empresa uuid, p_epigrafe uuid, p_fecha date default current_date)
returns numeric language plpgsql stable set search_path = public as $$
declare e public.epigrafes_iae%rowtype; v_alta date;
begin
  select * into e from public.epigrafes_iae where id = p_epigrafe and empresa_id = p_empresa;
  if not found or e.tipo = 'empresarial' then return 0; end if;
  if e.tipo in ('agricola','ganadera') then return e.retencion_pct; end if;
  select fecha_alta_actividad into v_alta from public.perfil_fiscal where empresa_id = p_empresa;
  if v_alta is not null and extract(year from p_fecha) <= extract(year from v_alta) + 2 then return 7; end if;
  return e.retencion_pct;
end $$;

-- Regla del 70 %: exención de pagos fraccionados (modelo 130) si el 70 % o más de los ingresos profesionales del año anterior llevó retención
create or replace function public.regla_70(p_empresa uuid, p_anio integer)
returns table (anio_referencia integer, ingresos_profesionales numeric, ingresos_con_retencion numeric,
               porcentaje_anterior numeric, exento_130 boolean, porcentaje_actual numeric)
language sql stable set search_path = public as $$
  with l as (
    select extract(year from d.fecha_emision)::int as anio, li.base, (li.irpf_pct > 0) as con_ret
      from public.documento_lineas li
      join public.documentos d on d.id = li.documento_id
      left join public.epigrafes_iae e on e.id = li.epigrafe_id
     where d.empresa_id = p_empresa and d.tipo in ('factura','rectificativa') and d.emitido_at is not null
       and (e.id is null or e.tipo = 'profesional')),
  a as (select coalesce(sum(base),0) tot, coalesce(sum(base) filter (where con_ret),0) ret from l where anio = p_anio - 1),
  c as (select coalesce(sum(base),0) tot, coalesce(sum(base) filter (where con_ret),0) ret from l where anio = p_anio)
  select p_anio - 1, a.tot, a.ret, case when a.tot > 0 then round(a.ret / a.tot * 100, 2) else 0 end,
         (a.tot > 0 and a.ret / a.tot >= 0.70),
         case when c.tot > 0 then round(c.ret / c.tot * 100, 2) else 0 end
    from a, c
$$;

-- Modelo 303: solo IVA soportado deducible (excluye tickets simplificados)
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
     where g.empresa_id = p_empresa and g.validado and g.iva_deducible and g.afecto_actividad
       and g.fecha >= r.d1 and g.fecha < r.d2
     group by gi.iva_pct)
  select 'iva_devengado'::text, iva_pct, base, cuota from dev
  union all select 'recargo_equivalencia', null, null, sum(recargo) from dev
  union all select 'iva_soportado_deducible', iva_pct, base, cuota from sop
  union all select 'resultado_303', null, null,
         coalesce((select sum(cuota + recargo) from dev),0) - coalesce((select sum(cuota) from sop),0)
$$;
drop function if exists public.modelo_130(uuid, integer, integer, numeric);

-- Libros registro oficiales
create or replace view public.v_libro_expedidas with (security_invoker = true) as
select d.empresa_id, d.numero_completo, d.fecha_emision, d.receptor_nif, d.receptor_nombre,
       case d.tipo when 'rectificativa' then 'R1' else 'F1' end as tipo_factura,
       li.tipo_operacion::text as tipo_operacion, li.iva_pct as tipo_iva,
       sum(li.base) as base_imponible, sum(li.cuota_iva) as cuota_iva, sum(li.cuota_recargo) as recargo_eq,
       sum(li.retencion) as retencion_irpf, d.total, d.hash_actual
  from public.documentos d join public.documento_lineas li on li.documento_id = d.id
 where d.tipo in ('factura','rectificativa') and d.emitido_at is not null
 group by d.id, d.empresa_id, d.numero_completo, d.fecha_emision, d.receptor_nif, d.receptor_nombre, d.tipo, d.total, d.hash_actual,
          li.tipo_operacion, li.iva_pct;

create or replace view public.v_libro_recibidas with (security_invoker = true) as
select g.empresa_id, g.id as gasto_id, g.fecha, g.numero_factura, g.proveedor_nif, g.proveedor_nombre,
       g.tipo_documento::text as tipo_documento, coalesce(gi.iva_pct, 0) as tipo_iva,
       coalesce(gi.base, g.base_imponible) as base_imponible, coalesce(gi.cuota, g.cuota_iva) as cuota_iva,
       g.iva_deducible, g.deducible_pct, g.retencion_irpf, g.total, g.categoria::text as categoria, g.validado
  from public.gastos g left join public.gastos_iva gi on gi.gasto_id = g.id;

create or replace view public.v_libro_bienes with (security_invoker = true) as
select empresa_id, id as bien_id, descripcion, fecha_adquisicion, valor_adquisicion, valor_residual, vida_util_anios,
       coef_amortizacion_pct, iva_soportado, nif_proveedor, numero_factura, fecha_baja
  from public.bienes_inversion;

create or replace view public.audit_logs with (security_invoker = true) as select * from public.audit_log;

-- RLS y triggers de las tablas nuevas
do $$
declare t text;
begin
  foreach t in array array['perfil_fiscal','epigrafes_iae','cuotas_autonomo','bienes_inversion'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.es_miembro(empresa_id))', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.es_miembro(empresa_id))', t||'_insert', t);
    execute format('drop policy if exists %I on public.%I', t||'_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.es_miembro(empresa_id)) with check (public.es_miembro(empresa_id))', t||'_update', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.es_admin(empresa_id))', t||'_delete', t);
    execute format('drop trigger if exists z_auditar on public.%I', t);
    execute format('create trigger z_auditar after insert or update or delete on public.%I for each row execute function public.trg_auditar()', t);
  end loop;
end $$;
drop trigger if exists z_updated_at on public.perfil_fiscal;
create trigger z_updated_at before update on public.perfil_fiscal for each row execute function public.set_updated_at();

alter table public.enlaces_firma enable row level security;
drop policy if exists enlaces_select on public.enlaces_firma;
create policy enlaces_select on public.enlaces_firma for select to authenticated using (public.es_miembro(empresa_id));
-- (sin INSERT/UPDATE/DELETE para usuarios: solo crear_enlace_firma() y responder_presupuesto())
drop trigger if exists z_auditar on public.enlaces_firma;
create trigger z_auditar after insert or update on public.enlaces_firma for each row execute function public.trg_auditar();

revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on public.enlaces_firma from authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.es_miembro(uuid), public.rol_en(uuid), public.es_admin(uuid), public.recalcular_totales(uuid),
  public.prefijo_serie(public.tipo_documento), public.crear_empresa(text, text, public.regimen_fiscal, text, text, text, text, text, text),
  public.emitir_documento(uuid), public.convertir_documento(uuid, public.tipo_documento), public.marcar_vencidas(uuid),
  public.facturar_horas(uuid, uuid[], numeric), public.recalcular_estado_cobro(uuid), public.sugerir_conciliacion(uuid, integer),
  public.modelo_303(uuid, integer, integer), public.modelo_111(uuid, integer, integer), public.modelo_347(uuid, integer),
  public.es_miembro_ruta(text), public.crear_enlace_firma(uuid), public.configurar_serie(uuid, public.tipo_documento, text, integer),
  public.retencion_sugerida(uuid, uuid, date), public.regla_70(uuid, integer) to authenticated;
grant execute on function public.presupuesto_publico(text), public.responder_presupuesto(text, boolean, text, text, text, text, text) to anon, authenticated;
