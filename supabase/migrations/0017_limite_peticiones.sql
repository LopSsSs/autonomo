-- 0017 · Límite de peticiones compartido entre todas las instancias de Netlify (las rutas públicas sin sesión).
-- La clave llega ya resumida con SHA-256 desde el servidor (nunca se guarda la IP en claro).
-- Tabla sin políticas RLS: solo accesible mediante la función SECURITY DEFINER.
-- APLICADA en remoto el 05-12 con OK de David.
create table if not exists public.limites_peticion (
  clave text primary key check (length(clave) between 16 and 128),
  inicio timestamptz not null default now(),
  n integer not null default 0
);
alter table public.limites_peticion enable row level security;
revoke all on public.limites_peticion from public, anon, authenticated;

-- Devuelve true si la petición entra dentro del límite (p_max por ventana de p_ventana_seg segundos).
create or replace function public.limite_peticion(p_clave text, p_max integer, p_ventana_seg integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if p_clave is null or length(p_clave) not between 16 and 128
     or p_max not between 1 and 1000 or p_ventana_seg not between 1 and 86400 then
    raise exception 'Parámetros no válidos' using errcode = '22023';
  end if;
  insert into public.limites_peticion as l (clave, inicio, n) values (p_clave, now(), 1)
  on conflict (clave) do update set
    n = case when l.inicio < now() - make_interval(secs => p_ventana_seg) then 1 else l.n + 1 end,
    inicio = case when l.inicio < now() - make_interval(secs => p_ventana_seg) then now() else l.inicio end
  returning n into v_n;
  -- Limpieza oportunista (≈1 de cada 50 llamadas) para que la tabla no crezca sin fin.
  if random() < 0.02 then delete from public.limites_peticion where inicio < now() - interval '1 day'; end if;
  return v_n <= p_max;
end $$;
revoke all on function public.limite_peticion(text, integer, integer) from public;
grant execute on function public.limite_peticion(text, integer, integer) to anon, authenticated;
