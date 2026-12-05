-- 0022 · Campañas de captación por correo (antes la app aparte «Decenal Envíos»).
-- La interfaz (Netlify) solo lee y escribe estas tablas con RLS. El ENVÍO lo hace un trabajador aparte (Hetzner), que es el
-- único que tiene las claves de SMTP, IMAP y Gemini, y que entra SOLO por las funciones camp_* con su token propio
-- (SHA-256 en camp_trabajador_token, un token por empresa). No se usa la clave service_role.
-- Defensas: un único envío «en curso» por empresa (si el trabajador se corta a mitad, ese envío queda «incierto» y lo decide
-- una persona: nunca se reenvía solo), tope por hora calculado aquí, bajas comprobadas en el momento de tomar cada envío,
-- revisión de los 10 primeros (estado «gate» → «revision») y, al arrancar, el trabajador pausa todo (nunca reanuda solo).
-- Requiere 0012 (puede_escribir_empresa). PENDIENTE de aplicar en remoto (necesita el OK de David).

/* ------------------------------------------------------------------ tablas ------------------------------------------------------------------ */

create table if not exists public.campana_contactos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  email text not null check (length(email) between 3 and 254 and email = lower(btrim(email))),
  nombre text not null default '' check (length(nombre) <= 120),
  empresa_nombre text not null default '' check (length(empresa_nombre) <= 160),
  telefono text not null default '' check (length(telefono) <= 40),
  telefono2 text not null default '' check (length(telefono2) <= 40),
  origen text not null default '' check (length(origen) <= 200),
  -- Limpieza con IA: la pide la interfaz («pendiente») y la hace el trabajador («hecha»). nombre/empresa originales en bruto.
  limpieza text not null default 'no' check (limpieza in ('no','pendiente','hecha')),
  bruto jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (empresa_id, email)
);
create index if not exists campana_contactos_limpieza_idx on public.campana_contactos(empresa_id) where limpieza = 'pendiente';

-- Lista de bajas (LSSI/RGPD): nunca se vuelve a escribir a estas direcciones. Desde la app no se borran.
create table if not exists public.campana_bajas (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  email text not null check (length(email) between 3 and 254 and email = lower(btrim(email))),
  motivo text not null default '' check (length(motivo) <= 300),
  origen text not null default 'manual' check (origen in ('manual','respuesta','importacion','migracion')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (empresa_id, email)
);

create table if not exists public.campana_plantillas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 120),
  asunto text not null check (length(asunto) between 1 and 200),
  cuerpo text not null check (length(cuerpo) between 1 and 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists campana_plantillas_empresa_idx on public.campana_plantillas(empresa_id);

create table if not exists public.campanas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 120),
  plantilla_id uuid references public.campana_plantillas(id) on delete set null,
  asunto text not null check (length(asunto) between 1 and 200),
  cuerpo text not null check (length(cuerpo) between 1 and 8000),
  modo text not null default 'simulacion' check (modo in ('simulacion','real')),
  estado text not null default 'borrador' check (estado in ('borrador','gate','revision','en_marcha','pausada','terminada','detenida')),
  motivo_pausa text check (length(motivo_pausa) <= 300),
  horario_laboral boolean not null default true,
  tope_hora integer not null default 200 check (tope_hora between 1 and 200),
  permite_reenvio boolean not null default false,
  gate_aprobado_at timestamptz,
  gate_aprobado_por uuid,
  iniciada_at timestamptz,
  terminada_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (id, empresa_id)
);
create index if not exists campanas_activas_idx on public.campanas(empresa_id, iniciada_at) where estado in ('gate','en_marcha');

create table if not exists public.campana_envios (
  id uuid primary key default gen_random_uuid(),
  campana_id uuid not null,
  empresa_id uuid not null,
  contacto_id uuid references public.campana_contactos(id) on delete set null,
  email text not null check (length(email) between 3 and 254 and email = lower(btrim(email))),
  nombre text not null default '' check (length(nombre) <= 120),
  empresa_nombre text not null default '' check (length(empresa_nombre) <= 160),
  -- Texto ya renderizado: lo que se ve en la vista previa es exactamente lo que sale.
  asunto text not null check (length(asunto) between 1 and 200),
  cuerpo text not null check (length(cuerpo) between 1 and 8000),
  orden integer not null default 0,
  estado text not null default 'pendiente'
    check (estado in ('pendiente','enviando','enviado','simulado','error','rebote','baja','incierto','quitado')),
  intentos integer not null default 0,
  codigo text check (length(codigo) <= 20),
  error text check (length(error) <= 400),
  message_id text check (length(message_id) <= 300),
  tomado_at timestamptz,
  enviado_at timestamptz,
  created_at timestamptz not null default now(),
  unique (campana_id, email),
  foreign key (campana_id, empresa_id) references public.campanas(id, empresa_id) on delete cascade
);
create index if not exists campana_envios_cola_idx on public.campana_envios(campana_id, orden) where estado = 'pendiente';
create index if not exists campana_envios_hora_idx on public.campana_envios(empresa_id, tomado_at);
create index if not exists campana_envios_email_idx on public.campana_envios(empresa_id, email);
-- Cerrojo duro: como mucho UN envío «enviando» por empresa (aunque arranquen dos trabajadores a la vez, el segundo falla aquí).
create unique index if not exists campana_envios_uno_en_curso on public.campana_envios(empresa_id) where estado = 'enviando';

create table if not exists public.campana_respuestas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  message_id text not null check (length(message_id) between 1 and 300),
  de_email text not null default '' check (length(de_email) <= 254),
  de_nombre text not null default '' check (length(de_nombre) <= 200),
  asunto text not null default '' check (length(asunto) <= 300),
  texto text not null default '' check (length(texto) <= 20000),
  fecha timestamptz,
  in_reply_to text check (length(in_reply_to) <= 300),
  referencias text[] not null default '{}',
  -- interesado | informacion | baja | automatico | otro (lo propone el trabajador; la persona lo puede cambiar)
  clasificacion text not null default 'otro' check (clasificacion in ('interesado','informacion','baja','automatico','otro')),
  estado text not null default 'por_contestar' check (estado in ('por_contestar','leida','contestada','descartada')),
  propuesta text check (length(propuesta) <= 6000),
  propuesta_estado text check (propuesta_estado in ('pedida','lista','error')),
  propuesta_error text check (length(propuesta_error) <= 300),
  -- Respuesta aprobada por la persona: sale a los 2-5 min (8:30-21:00) y se puede cancelar mientras tanto.
  aprobada_texto text check (length(aprobada_texto) <= 6000),
  envio_programado_at timestamptz,
  envio_tomado_at timestamptz,
  enviada_at timestamptz,
  envio_error text check (length(envio_error) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (empresa_id, message_id)
);
create index if not exists campana_respuestas_empresa_idx on public.campana_respuestas(empresa_id, fecha desc);

-- Ejemplos de respuestas reales que la IA usa como estilo (los extrae el trabajador; la persona los activa o desactiva).
create table if not exists public.campana_aprendizaje (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  cliente text not null check (length(cliente) between 1 and 4000),
  respuesta text not null check (length(respuesta) between 1 and 4000),
  huella text not null check (length(huella) <= 64),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (empresa_id, huella)
);

-- Estado visible del trabajador (latido) y su token (aparte, sin ninguna política: nadie lo lee desde la API).
create table if not exists public.camp_trabajador (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  latido_at timestamptz,
  estado text check (length(estado) <= 40),
  mensaje text check (length(mensaje) <= 300),
  live boolean not null default false,
  version text check (length(version) <= 40),
  siguiente_envio_at timestamptz,
  buzon_leido_at timestamptz
);
create table if not exists public.camp_trabajador_token (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now()
);

/* ------------------------------------------------------------------- RLS ------------------------------------------------------------------- */

alter table public.campana_contactos enable row level security;
alter table public.campana_bajas enable row level security;
alter table public.campana_plantillas enable row level security;
alter table public.campanas enable row level security;
alter table public.campana_envios enable row level security;
alter table public.campana_respuestas enable row level security;
alter table public.campana_aprendizaje enable row level security;
alter table public.camp_trabajador enable row level security;
alter table public.camp_trabajador_token enable row level security;
revoke all on public.camp_trabajador_token from anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['campana_contactos','campana_plantillas','campanas','campana_envios','campana_respuestas','campana_aprendizaje'] loop
    execute format('drop policy if exists %1$s_select on public.%1$s', t);
    execute format('create policy %1$s_select on public.%1$s for select using (public.es_miembro(empresa_id))', t);
    execute format('drop policy if exists %1$s_insert on public.%1$s', t);
    execute format('create policy %1$s_insert on public.%1$s for insert with check (public.puede_escribir_empresa(empresa_id))', t);
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('create policy %1$s_update on public.%1$s for update using (public.puede_escribir_empresa(empresa_id)) with check (public.puede_escribir_empresa(empresa_id))', t);
    execute format('drop policy if exists %1$s_delete on public.%1$s', t);
    execute format('create policy %1$s_delete on public.%1$s for delete using (public.puede_escribir_empresa(empresa_id))', t);
  end loop;
end $$;
-- Los envíos ya hechos no se borran desde la app (historial: evita volver a escribir a quien ya recibió el correo).
drop policy if exists campana_envios_delete on public.campana_envios;
create policy campana_envios_delete on public.campana_envios for delete
  using (public.puede_escribir_empresa(empresa_id) and estado in ('pendiente','quitado'));
-- Bajas: se consultan y se añaden, nunca se editan ni se borran desde la app.
drop policy if exists campana_bajas_select on public.campana_bajas;
create policy campana_bajas_select on public.campana_bajas for select using (public.es_miembro(empresa_id));
drop policy if exists campana_bajas_insert on public.campana_bajas;
create policy campana_bajas_insert on public.campana_bajas for insert with check (public.puede_escribir_empresa(empresa_id));
drop policy if exists camp_trabajador_select on public.camp_trabajador;
create policy camp_trabajador_select on public.camp_trabajador for select using (public.es_miembro(empresa_id));

/* --------------------------------------------------------- funciones de la interfaz --------------------------------------------------------- */

-- Genera (o rota) el token del trabajador. Solo propietario o administrador. Se muestra UNA vez; aquí solo queda su SHA-256.
create or replace function public.camp_generar_token(p_empresa uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_token text;
begin
  if not exists (select 1 from public.miembros m where m.empresa_id = p_empresa and m.user_id = auth.uid() and m.rol in ('owner','admin')) then
    raise exception 'Solo el propietario o un administrador puede generar el token del trabajador' using errcode = '42501';
  end if;
  v_token := 'camp_' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.camp_trabajador_token (empresa_id, token_hash)
  values (p_empresa, encode(extensions.digest(v_token, 'sha256'), 'hex'))
  on conflict (empresa_id) do update set token_hash = excluded.token_hash, created_at = now();
  return v_token;
end $$;
revoke all on function public.camp_generar_token(uuid) from public, anon;
grant execute on function public.camp_generar_token(uuid) to authenticated;

-- Cambios de estado de una campaña (validados aquí para que la interfaz no pueda saltarse la revisión de los 10 primeros).
create or replace function public.camp_accion(p_campana uuid, p_accion text) returns text
language plpgsql security definer set search_path = public as $$
declare c public.campanas%rowtype; v_nuevo text;
begin
  select * into c from public.campanas where id = p_campana for update;
  if not found or not public.puede_escribir_empresa(c.empresa_id) then raise exception 'Campaña inexistente' using errcode = '42501'; end if;
  v_nuevo := case
    when p_accion = 'iniciar' and c.estado = 'borrador' then 'gate'
    when p_accion = 'reanudar' and c.estado = 'pausada' then (case when c.gate_aprobado_at is null then 'gate' else 'en_marcha' end)
    when p_accion = 'aprobar' and c.estado = 'revision' then 'en_marcha'
    when p_accion = 'pausar' and c.estado in ('gate','revision','en_marcha') then 'pausada'
    when p_accion = 'detener' and c.estado not in ('terminada','detenida') then 'detenida'
  end;
  if v_nuevo is null then raise exception 'No se puede «%» una campaña en estado «%»', p_accion, c.estado; end if;
  update public.campanas set estado = v_nuevo,
    motivo_pausa = case when v_nuevo = 'pausada' then 'Pausada a mano' else null end,
    iniciada_at = coalesce(iniciada_at, case when v_nuevo = 'gate' then now() end),
    gate_aprobado_at = case when p_accion = 'aprobar' then now() else gate_aprobado_at end,
    gate_aprobado_por = case when p_accion = 'aprobar' then auth.uid() else gate_aprobado_por end,
    terminada_at = case when v_nuevo = 'detenida' then now() else terminada_at end
  where id = c.id;
  if v_nuevo = 'detenida' then
    update public.campana_envios set estado = 'quitado' where campana_id = c.id and estado = 'pendiente';
  end if;
  return v_nuevo;
end $$;
revoke all on function public.camp_accion(uuid, text) from public, anon;
grant execute on function public.camp_accion(uuid, text) to authenticated;

-- Correos que ya recibieron un envío REAL (para no repetir al crear una campaña nueva).
create or replace function public.camp_ya_enviados(p_empresa uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct e.email from public.campana_envios e join public.campanas c on c.id = e.campana_id
   where e.empresa_id = p_empresa and public.es_miembro(p_empresa) and c.modo = 'real' and e.estado in ('enviado','incierto','enviando')
$$;
revoke all on function public.camp_ya_enviados(uuid) from public, anon;
grant execute on function public.camp_ya_enviados(uuid) to authenticated;

/* ------------------------------------------------------- funciones del trabajador ------------------------------------------------------- */

-- Empresa del token (o error). Todas las camp_* del trabajador empiezan por aquí.
create or replace function public.camp_empresa_token(p_token text) returns uuid
language plpgsql stable security definer set search_path = public, extensions as $$
declare v uuid;
begin
  if coalesce(p_token, '') = '' then raise exception 'Token no válido' using errcode = '42501'; end if;
  select empresa_id into v from public.camp_trabajador_token where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if v is null then raise exception 'Token no válido' using errcode = '42501'; end if;
  return v;
end $$;
revoke all on function public.camp_empresa_token(text) from public, anon, authenticated;

-- Al arrancar: pausa lo que estaba en marcha (nunca reanuda solo) y deja «incierto» cualquier envío cortado a mitad.
create or replace function public.camp_arrancar(p_token text, p_live boolean, p_version text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); n_pausadas integer; n_inciertos integer;
begin
  update public.campanas set estado = 'pausada', motivo_pausa = 'Reinicio del trabajador: revisa y reanuda'
   where empresa_id = v and estado in ('gate','en_marcha');
  get diagnostics n_pausadas = row_count;
  update public.campana_envios set estado = 'incierto', error = 'El trabajador se cortó durante el envío: comprueba en el buzón si salió'
   where empresa_id = v and estado = 'enviando';
  get diagnostics n_inciertos = row_count;
  update public.campana_respuestas set envio_error = 'Incierto: el trabajador se cortó durante el envío; comprueba en el buzón si salió'
   where empresa_id = v and envio_tomado_at is not null and enviada_at is null and envio_error is null;
  insert into public.camp_trabajador (empresa_id, latido_at, estado, mensaje, live, version)
  values (v, now(), 'arrancado', null, coalesce(p_live, false), left(p_version, 40))
  on conflict (empresa_id) do update set latido_at = now(), estado = 'arrancado', mensaje = null,
    live = coalesce(p_live, false), version = left(p_version, 40), siguiente_envio_at = null;
  return jsonb_build_object('empresa_id', v, 'pausadas', n_pausadas, 'inciertos', n_inciertos);
end $$;

create or replace function public.camp_latido(p_token text, p_estado text, p_mensaje text, p_siguiente timestamptz, p_buzon timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token);
begin
  update public.camp_trabajador set latido_at = now(), estado = left(p_estado, 40), mensaje = left(p_mensaje, 300),
    siguiente_envio_at = p_siguiente, buzon_leido_at = coalesce(p_buzon, buzon_leido_at)
  where empresa_id = v;
end $$;

-- Toma el siguiente envío. Devuelve {espera: motivo} si no toca enviar todavía, o el envío ya marcado «enviando».
create or replace function public.camp_tomar_envio(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v uuid := public.camp_empresa_token(p_token);
  c public.campanas%rowtype; e public.campana_envios%rowtype;
  v_local timestamp := now() at time zone 'Europe/Madrid';
  v_min integer; n_hora integer; n_hechos integer; i integer := 0;
begin
  -- Un solo envío en curso por empresa: si otro trabajador (o uno colgado) tiene uno, aquí no se toma nada.
  if exists (select 1 from public.campana_envios where empresa_id = v and estado = 'enviando') then
    return jsonb_build_object('espera', 'en_curso');
  end if;
  select * into c from public.campanas where empresa_id = v and estado in ('gate','en_marcha')
   order by iniciada_at nulls last, created_at limit 1 for update skip locked;
  if not found then return jsonb_build_object('espera', 'sin_campanas'); end if;

  if c.horario_laboral then
    v_min := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;
    if extract(isodow from v_local) > 5 or not ((v_min >= 540 and v_min < 840) or (v_min >= 960 and v_min < 1170)) then
      return jsonb_build_object('espera', 'fuera_de_horario', 'campana_id', c.id);
    end if;
  end if;

  select count(*) into n_hora from public.campana_envios
   where empresa_id = v and tomado_at > now() - interval '1 hour' and estado in ('enviado','simulado','error','rebote','incierto','enviando');
  if n_hora >= c.tope_hora then return jsonb_build_object('espera', 'tope_hora', 'campana_id', c.id); end if;

  if c.estado = 'gate' then
    select count(*) into n_hechos from public.campana_envios
     where campana_id = c.id and estado in ('enviado','simulado','error','rebote','incierto');
    if n_hechos >= 10 then
      update public.campanas set estado = 'revision' where id = c.id;
      return jsonb_build_object('espera', 'revision', 'campana_id', c.id);
    end if;
  end if;

  loop
    i := i + 1;
    select * into e from public.campana_envios where campana_id = c.id and estado = 'pendiente'
     order by orden, created_at limit 1 for update skip locked;
    if not found then
      if not exists (select 1 from public.campana_envios where campana_id = c.id and estado in ('pendiente','enviando')) then
        update public.campanas set estado = 'terminada', terminada_at = now() where id = c.id;
      end if;
      return jsonb_build_object('espera', 'cola_vacia', 'campana_id', c.id);
    end if;
    -- Bajas y (salvo reenvío) quien ya recibió un envío real: se descartan en el momento, no solo al crear la campaña.
    if exists (select 1 from public.campana_bajas b where b.empresa_id = v and b.email = e.email) then
      update public.campana_envios set estado = 'baja', error = 'Está en la lista de bajas' where id = e.id;
    elsif c.modo = 'real' and not c.permite_reenvio and exists (
        select 1 from public.campana_envios x join public.campanas xc on xc.id = x.campana_id
         where x.empresa_id = v and x.email = e.email and x.id <> e.id and xc.modo = 'real' and x.estado in ('enviado','incierto','enviando')) then
      update public.campana_envios set estado = 'quitado', error = 'Ya recibió un envío real en otra campaña' where id = e.id;
    else
      update public.campana_envios set estado = 'enviando', tomado_at = now(), intentos = intentos + 1, error = null where id = e.id;
      return jsonb_build_object('id', e.id, 'campana_id', c.id, 'modo', c.modo, 'email', e.email,
                                'asunto', e.asunto, 'cuerpo', e.cuerpo, 'gate', c.estado = 'gate');
    end if;
    if i >= 200 then return jsonb_build_object('espera', 'muchas_bajas', 'campana_id', c.id); end if;
  end loop;
end $$;

-- Resultado de un envío tomado. p_pausar: motivo para pausar la campaña (error general: cuenta, red, servidor) y devolver
-- el contacto a la cola sin consumirlo.
create or replace function public.camp_resultado_envio(p_token text, p_envio uuid, p_estado text, p_codigo text, p_error text,
                                                       p_message_id text, p_pausar text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); e public.campana_envios%rowtype;
begin
  if p_estado not in ('enviado','simulado','error','rebote','pendiente','incierto') then raise exception 'Estado no válido'; end if;
  select * into e from public.campana_envios where id = p_envio and empresa_id = v for update;
  if not found or e.estado <> 'enviando' then raise exception 'Ese envío no está en curso'; end if;
  update public.campana_envios set estado = p_estado, codigo = left(p_codigo, 20), error = left(p_error, 400),
    message_id = left(p_message_id, 300), enviado_at = case when p_estado in ('enviado','simulado') then now() end
  where id = e.id;
  if p_pausar is not null then
    update public.campanas set estado = 'pausada', motivo_pausa = left(p_pausar, 300) where id = e.campana_id and estado in ('gate','en_marcha');
  end if;
end $$;

-- Contactos con limpieza pedida (lote) y guardado del resultado.
create or replace function public.camp_limpieza_pendiente(p_token text, p_limite integer) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'empresa', empresa_nombre) order by created_at), '[]'::jsonb)
    from (select * from public.campana_contactos
           where empresa_id = public.camp_empresa_token(p_token) and limpieza = 'pendiente'
           order by created_at limit least(greatest(coalesce(p_limite, 80), 1), 400)) s
$$;

create or replace function public.camp_guardar_limpieza(p_token text, p_filas jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); f jsonb; n integer := 0;
begin
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) loop
    update public.campana_contactos
       set bruto = coalesce(bruto, jsonb_build_object('nombre', nombre, 'empresa', empresa_nombre)),
           nombre = left(coalesce(f->>'nombre', nombre), 120), empresa_nombre = left(coalesce(f->>'empresa', empresa_nombre), 160),
           limpieza = 'hecha'
     where id = (f->>'id')::uuid and empresa_id = v and limpieza = 'pendiente';
    n := n + 1;
  end loop;
  return n;
end $$;

-- Baja detectada en el buzón (o pedida por el trabajador): se registra y se sacan de la cola sus envíos pendientes.
create or replace function public.camp_registrar_baja(p_token text, p_email text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'Correo no válido'; end if;
  insert into public.campana_bajas (empresa_id, email, motivo, origen, created_by)
  values (v, v_email, left(coalesce(p_motivo, ''), 300), 'respuesta', null) on conflict do nothing;
  update public.campana_envios set estado = 'baja', error = 'Pidió la baja' where empresa_id = v and email = v_email and estado = 'pendiente';
end $$;

-- Correo recibido (upsert por Message-ID). Devuelve {id, nuevo}.
create or replace function public.camp_guardar_respuesta(p_token text, p_r jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); v_id uuid; v_nuevo boolean; v_de text := lower(coalesce(p_r->>'de_email', ''));
begin
  if not exists (select 1 from public.campana_envios e where e.empresa_id = v and e.estado in ('enviado','simulado','incierto')
                   and (e.email = v_de or (e.message_id is not null and (e.message_id = p_r->>'in_reply_to'
                        or e.message_id in (select jsonb_array_elements_text(coalesce(p_r->'referencias', '[]'::jsonb))))))) then
    return jsonb_build_object('ignorado', true);
  end if;
  insert into public.campana_respuestas (empresa_id, message_id, de_email, de_nombre, asunto, texto, fecha, in_reply_to, referencias, clasificacion)
  values (v, left(p_r->>'message_id', 300), left(lower(coalesce(p_r->>'de_email', '')), 254), left(coalesce(p_r->>'de_nombre', ''), 200),
          left(coalesce(p_r->>'asunto', ''), 300), left(coalesce(p_r->>'texto', ''), 20000), (p_r->>'fecha')::timestamptz,
          left(p_r->>'in_reply_to', 300),
          coalesce(array(select left(x, 300) from jsonb_array_elements_text(coalesce(p_r->'referencias', '[]'::jsonb)) x limit 20), '{}'),
          coalesce(nullif(p_r->>'clasificacion', ''), 'otro'))
  on conflict (empresa_id, message_id) do nothing
  returning id into v_id;
  v_nuevo := v_id is not null;
  if not v_nuevo then select id into v_id from public.campana_respuestas where empresa_id = v and message_id = left(p_r->>'message_id', 300); end if;
  return jsonb_build_object('id', v_id, 'nuevo', v_nuevo);
end $$;

-- Cuáles de estos Message-ID ya están guardados (así la IA solo clasifica los correos nuevos).
create or replace function public.camp_respuestas_conocidas(p_token text, p_ids text[]) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(message_id), '{}') from public.campana_respuestas
   where empresa_id = public.camp_empresa_token(p_token) and message_id = any(coalesce(p_ids, '{}'))
$$;

-- Clasificación decidida por el trabajador después de guardar (detector de bajas con IA, propuesta de Gemini).
-- Nunca pisa una clasificación «baja» ya puesta.
create or replace function public.camp_clasificar_respuesta(p_token text, p_id uuid, p_clasificacion text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token);
begin
  if p_clasificacion not in ('interesado','informacion','baja','automatico','otro') then raise exception 'Clasificación no válida'; end if;
  update public.campana_respuestas set clasificacion = p_clasificacion, updated_at = now()
   where id = p_id and empresa_id = v and clasificacion <> 'baja';
end $$;

-- Marcas del buzón (leído / contestado a mano desde otro programa).
create or replace function public.camp_marcas(p_token text, p_marcas jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); f jsonb; n integer := 0; k integer;
begin
  for f in select * from jsonb_array_elements(coalesce(p_marcas, '[]'::jsonb)) loop
    update public.campana_respuestas
       set estado = case when (f->>'contestada')::boolean then 'contestada' when (f->>'leida')::boolean then 'leida' else estado end,
           updated_at = now()
     where empresa_id = v and message_id = f->>'message_id' and estado in ('por_contestar','leida');
    get diagnostics k = row_count; n := n + k;
  end loop;
  return n;
end $$;

-- Trabajo pendiente de respuestas: propuestas pedidas y respuestas aprobadas cuya hora ya llegó. Incluye los ejemplos activos.
create or replace function public.camp_trabajo_respuestas(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token);
begin
  return jsonb_build_object(
    'proponer', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'de_email', de_email, 'de_nombre', de_nombre, 'asunto', asunto, 'texto', texto))
                            from (select * from public.campana_respuestas where empresa_id = v and propuesta_estado = 'pedida' order by created_at limit 5) s), '[]'::jsonb),
    'enviar', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'para', de_email, 'asunto', asunto, 'texto', aprobada_texto,
                                                            'message_id', message_id, 'referencias', to_jsonb(referencias)))
                          from (select * from public.campana_respuestas where empresa_id = v and aprobada_texto is not null
                                   and enviada_at is null and envio_error is null and envio_tomado_at is null and envio_programado_at <= now() order by envio_programado_at limit 5) s), '[]'::jsonb),
    'ejemplos', coalesce((select jsonb_agg(jsonb_build_object('cliente', cliente, 'respuesta', respuesta))
                            from (select * from public.campana_aprendizaje where empresa_id = v and activo order by created_at desc limit 8) s), '[]'::jsonb));
end $$;

create or replace function public.camp_guardar_propuesta(p_token text, p_id uuid, p_texto text, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token);
begin
  update public.campana_respuestas
     set propuesta = case when p_error is null then left(p_texto, 6000) else propuesta end,
         propuesta_estado = case when p_error is null then 'lista' else 'error' end,
         propuesta_error = left(p_error, 300), updated_at = now()
   where id = p_id and empresa_id = v and propuesta_estado = 'pedida';
end $$;

create or replace function public.camp_tomar_respuesta(p_token text, p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); r public.campana_respuestas%rowtype;
begin
  select * into r from public.campana_respuestas where id = p_id and empresa_id = v for update;
  if not found or r.enviada_at is not null or r.envio_tomado_at is not null or r.aprobada_texto is null or r.envio_error is not null then return false; end if;
  if r.estado not in ('por_contestar','leida') then
    update public.campana_respuestas set envio_error = 'Ya estaba contestada o descartada: no se envía' where id = r.id; return false;
  end if;
  if exists (select 1 from public.campana_bajas b where b.empresa_id = v and b.email = r.de_email) then
    update public.campana_respuestas set envio_error = 'El contacto está en la lista de bajas: no se le contesta' where id = r.id; return false;
  end if;
  update public.campana_respuestas set envio_tomado_at = now() where id = r.id;
  return true;
end $$;

create or replace function public.camp_resultado_respuesta(p_token text, p_id uuid, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token);
begin
  update public.campana_respuestas
     set enviada_at = case when p_error is null then now() end, envio_error = left(p_error, 400),
         estado = case when p_error is null then 'contestada' else estado end, updated_at = now()
   where id = p_id and empresa_id = v and enviada_at is null;
end $$;

create or replace function public.camp_guardar_ejemplo(p_token text, p_cliente text, p_respuesta text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v uuid := public.camp_empresa_token(p_token);
begin
  insert into public.campana_aprendizaje (empresa_id, cliente, respuesta, huella)
  values (v, left(p_cliente, 4000), left(p_respuesta, 4000), encode(extensions.digest(coalesce(p_cliente, '') || '|' || coalesce(p_respuesta, ''), 'sha256'), 'hex'))
  on conflict (empresa_id, huella) do nothing;
end $$;

-- El trabajador entra con la clave pública (anon) + su token; nada más tiene permiso.
do $$
declare f text;
begin
  foreach f in array array['camp_arrancar(text, boolean, text)', 'camp_latido(text, text, text, timestamptz, timestamptz)',
    'camp_tomar_envio(text)', 'camp_resultado_envio(text, uuid, text, text, text, text, text)', 'camp_limpieza_pendiente(text, integer)',
    'camp_guardar_limpieza(text, jsonb)', 'camp_registrar_baja(text, text, text)', 'camp_guardar_respuesta(text, jsonb)',
    'camp_marcas(text, jsonb)', 'camp_clasificar_respuesta(text, uuid, text)', 'camp_respuestas_conocidas(text, text[])', 'camp_trabajo_respuestas(text)', 'camp_guardar_propuesta(text, uuid, text, text)',
    'camp_resultado_respuesta(text, uuid, text)', 'camp_tomar_respuesta(text, uuid)', 'camp_guardar_ejemplo(text, text, text)'] loop
    execute format('revoke all on function public.%s from public, authenticated', f);
    execute format('grant execute on function public.%s to anon', f);
  end loop;
end $$;
