-- 0005 · Endurecimiento de seguridad tras la auditoría del 4-12-2026 (ECC security-reviewer + Triada)
-- Idempotente. No toca la lógica fiscal (303/347/IRPF); solo permisos, integridad y límites.

-- ── A1. Una línea de una factura emitida no puede "mudarse" a otro documento ──────────────────────
create or replace function public.trg_linea_no_mover() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.documento_id is distinct from old.documento_id then
    raise exception 'Una línea no puede cambiarse de documento (cree una nueva en el destino)';
  end if;
  if new.empresa_id is distinct from old.empresa_id then
    raise exception 'La empresa de una línea no puede modificarse';
  end if;
  return new;
end $$;
drop trigger if exists a0_linea_no_mover on public.documento_lineas;
create trigger a0_linea_no_mover before update on public.documento_lineas
  for each row execute function public.trg_linea_no_mover();
revoke execute on function public.trg_linea_no_mover() from public, anon, authenticated;

-- ── A2. Roles: solo un owner toca owners; nunca se queda la empresa sin owner ─────────────────────
create or replace function public.trg_miembros_guardar() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_actor uuid := auth.uid(); v_rol public.rol_miembro; v_otros int;
begin
  if v_actor is null then  -- migraciones / service_role
    return case tg_op when 'DELETE' then old else new end;
  end if;
  select m.rol into v_rol from public.miembros m
   where m.empresa_id = coalesce(new.empresa_id, old.empresa_id) and m.user_id = v_actor;

  if tg_op = 'INSERT' then
    -- Alta del primer owner al crear la empresa (crear_empresa): la empresa aún no tiene miembros.
    if not exists (select 1 from public.miembros m where m.empresa_id = new.empresa_id) then
      if new.rol = 'owner' and new.user_id = v_actor then return new; end if;
      raise exception 'El primer miembro debe ser el propietario que crea la empresa';
    end if;
    if new.rol = 'owner' and v_rol is distinct from 'owner' then
      raise exception 'Solo un propietario puede nombrar propietarios';
    end if;
    if new.rol = 'admin' and v_rol is distinct from 'owner' then
      raise exception 'Solo un propietario puede nombrar administradores';
    end if;
    return new;
  end if;

  -- Si la empresa ya no existe, es un borrado en cascada: se permite.
  if tg_op = 'DELETE' and not exists (select 1 from public.empresas e where e.id = old.empresa_id) then
    return old;
  end if;

  if (old.rol = 'owner' or (tg_op = 'UPDATE' and new.rol = 'owner')) and v_rol is distinct from 'owner' then
    raise exception 'Solo un propietario puede modificar o retirar propietarios';
  end if;
  if tg_op = 'UPDATE' and new.rol = 'admin' and old.rol = 'member' and v_rol is distinct from 'owner' then
    raise exception 'Solo un propietario puede nombrar administradores';
  end if;
  if tg_op = 'UPDATE' and (new.empresa_id is distinct from old.empresa_id or new.user_id is distinct from old.user_id) then
    raise exception 'No se puede reasignar una membresía';
  end if;
  if old.rol = 'owner' and (tg_op = 'DELETE' or new.rol <> 'owner') then
    select count(*) into v_otros from public.miembros m
     where m.empresa_id = old.empresa_id and m.rol = 'owner' and m.user_id <> old.user_id;
    if v_otros = 0 then raise exception 'La empresa debe conservar al menos un propietario'; end if;
  end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
drop trigger if exists a0_miembros_guardar on public.miembros;
create trigger a0_miembros_guardar before insert or update or delete on public.miembros
  for each row execute function public.trg_miembros_guardar();
revoke execute on function public.trg_miembros_guardar() from public, anon, authenticated;

-- ── M4. recalcular_estado_cobro: solo para miembros de la empresa del documento ───────────────────
create or replace function public.recalcular_estado_cobro(p_doc uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.documentos%rowtype; v_cobrado numeric; v_estado public.estado_documento;
begin
  select * into d from public.documentos where id = p_doc;
  if not found or d.emitido_at is null or d.tipo not in ('factura','rectificativa') then return; end if;
  if auth.uid() is not null and not public.es_miembro(d.empresa_id) then return; end if;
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

-- ── M7. El tiempo se registra siempre a nombre de quien lo introduce ──────────────────────────────
create or replace function public.trg_tiempo_usuario() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.user_id := auth.uid();
    elsif new.user_id is distinct from old.user_id then new.user_id := old.user_id; end if;
  end if;
  return new;
end $$;
drop trigger if exists a0_tiempo_usuario on public.registros_tiempo;
create trigger a0_tiempo_usuario before insert or update on public.registros_tiempo
  for each row execute function public.trg_tiempo_usuario();
revoke execute on function public.trg_tiempo_usuario() from public, anon, authenticated;

-- ── M3. Firma pública: límites de longitud y formato en la propia función ─────────────────────────
do $$
declare v_def text;
begin
  select pg_get_functiondef('public.responder_presupuesto(text,boolean,text,text,text,text,text)'::regprocedure) into v_def;
  if v_def not like '%datos_no_validos%' then
    v_def := replace(v_def,
      $a$  if coalesce(trim(p_nombre),'') = '' then return$a$,
      $b$  if length(coalesce(p_nombre,'')) > 200 or length(coalesce(p_nif,'')) > 20 or length(coalesce(p_ip,'')) > 64
       or length(coalesce(p_firma,'')) > 400000
       or (p_aceptar and left(coalesce(p_firma,''), 22) <> 'data:image/png;base64,') then
    return jsonb_build_object('ok', false, 'error', 'datos_no_validos');
  end if;
  if coalesce(trim(p_nombre),'') = '' then return$b$);
    execute v_def;
  end if;
end $$;

-- ── Veri*factu: ImporteTotal y QR = total ANTES de la retención de IRPF (no se informa en el registro) ─
do $$
declare v_def text;
begin
  select pg_get_functiondef('public._emitir_core(uuid)'::regprocedure) into v_def;
  if v_def like '%round(d.total, 2)::text%' then
    v_def := replace(v_def, 'round(d.total, 2)::text', 'round(d.total + d.retencion_irpf, 2)::text');
    execute v_def;
  end if;
end $$;

-- ── A3. Límite de uso del OCR con IA (por usuario; funciona también en serverless) ────────────────
create table if not exists public.ocr_uso (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  ts timestamptz not null default now()
);
create index if not exists ocr_uso_user_ts_idx on public.ocr_uso(user_id, ts desc);
alter table public.ocr_uso enable row level security;
revoke all on public.ocr_uso from public, anon, authenticated;

create or replace function public.ocr_registrar_uso() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := auth.uid(); v_min int; v_dia int;
begin
  if v_user is null then return 'sin_sesion'; end if;
  if not exists (select 1 from public.miembros m where m.user_id = v_user) then return 'sin_empresa'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ocr:' || v_user::text, 0));
  delete from public.ocr_uso where ts < now() - interval '2 days' and user_id = v_user;
  select count(*) filter (where ts > now() - interval '1 minute'),
         count(*) filter (where ts > now() - interval '1 day')
    into v_min, v_dia from public.ocr_uso where user_id = v_user;
  if v_min >= 8 then return 'limite_minuto'; end if;
  if v_dia >= 150 then return 'limite_dia'; end if;
  insert into public.ocr_uso(user_id) values (v_user);
  return 'ok';
end $$;
revoke execute on function public.ocr_registrar_uso() from public, anon;
grant execute on function public.ocr_registrar_uso() to authenticated;
