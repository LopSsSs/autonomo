-- 0034 · Pestaña «Piscinas» (fontanería de piscinas). Módulo independiente: solo comparte empresa, sesión y permisos.
-- No toca ninguna tabla existente. Reversible con supabase/rollback/0034_piscinas_down.sql.
-- Requiere 0001 y 0012 (es_miembro, puede_escribir_empresa, es_miembro_ruta, es_escritor_ruta).
-- Aplicada en remoto el 2026-12-29.

create table public.piscina_obras (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 160),
  direccion text,
  fecha date not null default current_date,
  forma text not null default 'rectangular' check (forma in ('rectangular','ovalada','rinon','libre')),
  tipo_vaso text,
  largo numeric(6,2) check (largo > 0 and largo <= 100),
  ancho numeric(6,2) check (ancho > 0 and ancho <= 100),
  profundidad numeric(5,2) check (profundidad > 0 and profundidad <= 10),
  volumen_m3 numeric(8,2) check (volumen_m3 >= 0),
  volumen_origen text not null default 'medidas' check (volumen_origen in ('medidas','foto')),
  estimacion jsonb,
  estado text not null default 'pendiente' check (estado in ('pendiente','en_curso','terminada')),
  caudal_m3h numeric(6,2) check (caudal_m3h > 0 and caudal_m3h <= 500),
  sal_objetivo_gl numeric(4,2) not null default 4 check (sal_objetivo_gl > 0 and sal_objetivo_gl <= 40),
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, empresa_id)
);

create table public.piscina_equipos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  obra_id uuid not null,
  tipo text not null check (tipo in ('bomba','filtro','clorador_salino','cuadro_electrico','otro')),
  marca text, modelo text, numero_serie text, fecha_instalacion date, notas text,
  created_at timestamptz not null default now(),
  foreign key (obra_id, empresa_id) references public.piscina_obras(id, empresa_id) on delete cascade
);

create table public.piscina_pasos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  obra_id uuid not null,
  clave text,
  titulo text not null check (length(btrim(titulo)) between 1 and 200),
  orden integer not null default 0,
  completado_at timestamptz,
  datos jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (obra_id, clave),
  foreign key (obra_id, empresa_id) references public.piscina_obras(id, empresa_id) on delete cascade
);

create table public.piscina_partes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  obra_id uuid not null,
  fecha date not null default current_date,
  horas numeric(4,2) check (horas >= 0 and horas <= 24),
  trabajo text not null check (length(btrim(trabajo)) > 0),
  materiales text, incidencias text,
  created_at timestamptz not null default now(),
  unique (id, empresa_id),
  foreign key (obra_id, empresa_id) references public.piscina_obras(id, empresa_id) on delete cascade
);

create table public.piscina_averias (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  obra_id uuid not null,
  fecha date not null default current_date,
  sintoma text not null check (length(btrim(sintoma)) > 0),
  causa text, solucion text,
  created_at timestamptz not null default now(),
  foreign key (obra_id, empresa_id) references public.piscina_obras(id, empresa_id) on delete cascade
);

create table public.piscina_fotos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  obra_id uuid not null,
  parte_id uuid,
  ruta text not null check (split_part(ruta, '/', 1) = empresa_id::text),
  created_at timestamptz not null default now(),
  foreign key (obra_id, empresa_id) references public.piscina_obras(id, empresa_id) on delete cascade,
  foreign key (parte_id, empresa_id) references public.piscina_partes(id, empresa_id) on delete cascade
);

-- Historial del asistente. obra_id nulo = consulta general. ambito separa «cuadros eléctricos» del resto.
create table public.piscina_mensajes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  obra_id uuid,
  ambito text not null check (ambito in ('general','cuadros')),
  rol text not null check (rol in ('usuario','asistente')),
  texto text not null,
  foto_ruta text check (foto_ruta is null or split_part(foto_ruta, '/', 1) = empresa_id::text),
  created_at timestamptz not null default now(),
  foreign key (obra_id, empresa_id) references public.piscina_obras(id, empresa_id) on delete cascade
);

create index piscina_obras_empresa_idx on public.piscina_obras(empresa_id, fecha desc);
create index piscina_equipos_obra_idx on public.piscina_equipos(obra_id);
create index piscina_pasos_obra_idx on public.piscina_pasos(obra_id, orden);
create index piscina_partes_obra_idx on public.piscina_partes(obra_id, fecha desc);
create index piscina_averias_obra_idx on public.piscina_averias(obra_id, fecha desc);
create index piscina_fotos_obra_idx on public.piscina_fotos(obra_id);
create index piscina_mensajes_idx on public.piscina_mensajes(empresa_id, ambito, obra_id, created_at);

-- RLS: lee cualquier miembro (también «asesor»); escribe y borra quien puede escribir.
do $$
declare t text;
begin
  foreach t in array array['piscina_obras','piscina_equipos','piscina_pasos','piscina_partes','piscina_averias','piscina_fotos','piscina_mensajes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.es_miembro(empresa_id))', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.puede_escribir_empresa(empresa_id))', t||'_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.puede_escribir_empresa(empresa_id)) with check (public.puede_escribir_empresa(empresa_id))', t||'_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.puede_escribir_empresa(empresa_id))', t||'_delete', t);
  end loop;
end $$;

-- Fotos: bucket privado propio, ruta <empresa_id>/...
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('piscinas', 'piscinas', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy piscinas_fotos_select on storage.objects for select to authenticated
  using (bucket_id = 'piscinas' and public.es_miembro_ruta(name));
create policy piscinas_fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'piscinas' and public.es_escritor_ruta(name));
create policy piscinas_fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'piscinas' and public.es_escritor_ruta(name));
