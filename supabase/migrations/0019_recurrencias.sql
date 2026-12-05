-- 0019 · Facturas y gastos recurrentes.
-- Cada recurrencia apunta a una PLANTILLA (una factura o un gasto ya existentes) y, cuando llega su fecha, el cron diario
-- crea una copia: las facturas como BORRADOR (nunca se emiten ni se remiten a la AEAT solas: las emite la persona) y los
-- gastos SIN VALIDAR (sin número de factura ni archivo, para completarlos con el justificante real).
-- Requiere 0012 (puede_escribir_empresa) y 0015 (patrón de token del trabajador). APLICADA en remoto el 05-12 con OK de David.

create table if not exists public.recurrencias (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tipo text not null check (tipo in ('factura','gasto')),
  documento_id uuid,
  gasto_id uuid,
  frecuencia text not null check (frecuencia in ('mensual','trimestral','anual')),
  proxima date not null,
  -- Día del mes de la plantilla: evita la deriva 31 → 28 → 28 al sumar meses (se usa el último día si el mes es más corto).
  dia smallint check (dia between 1 and 31),
  activa boolean not null default true,
  ultima_generada date,
  ultimo_creado_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check ((tipo = 'factura' and documento_id is not null and gasto_id is null)
      or (tipo = 'gasto' and gasto_id is not null and documento_id is null)),
  foreign key (documento_id, empresa_id) references public.documentos(id, empresa_id) on delete cascade,
  foreign key (gasto_id, empresa_id) references public.gastos(id, empresa_id) on delete cascade
);
create index if not exists recurrencias_pendientes_idx on public.recurrencias(proxima) where activa;
create index if not exists recurrencias_empresa_idx on public.recurrencias(empresa_id);

alter table public.recurrencias enable row level security;
drop policy if exists recurrencias_select on public.recurrencias;
create policy recurrencias_select on public.recurrencias for select using (public.es_miembro(empresa_id));
drop policy if exists recurrencias_insert on public.recurrencias;
create policy recurrencias_insert on public.recurrencias for insert with check (public.puede_escribir_empresa(empresa_id));
drop policy if exists recurrencias_update on public.recurrencias;
create policy recurrencias_update on public.recurrencias for update using (public.puede_escribir_empresa(empresa_id))
  with check (public.puede_escribir_empresa(empresa_id));
drop policy if exists recurrencias_delete on public.recurrencias;
create policy recurrencias_delete on public.recurrencias for delete using (public.puede_escribir_empresa(empresa_id));

-- Columnas copiables de una tabla (todas menos las indicadas y las generadas): así la copia no se queda corta si la
-- tabla gana columnas en el futuro.
create or replace function public._columnas_copiables(p_tabla text, p_excluir text[]) returns text
language sql stable set search_path = public as $$
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position)
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = p_tabla and c.column_name <> all(p_excluir)
     and c.is_generated = 'NEVER' and c.identity_generation is null
$$;
revoke all on function public._columnas_copiables(text, text[]) from public, anon, authenticated;

-- Genera lo pendiente (una copia por recurrencia y ejecución; si hay atraso, el cron lo recupera en días sucesivos).
create or replace function public.generar_recurrencias(p_token text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.recurrencias%rowtype;
  d public.documentos%rowtype;
  v_nuevo uuid; v_cols text; v_n integer := 0;
  v_paso interval; v_mes date; v_ult integer; v_dia integer;
begin
  if not public.vf_token_ok(p_token) then raise exception 'Token no válido' using errcode = '42501'; end if;
  for r in select * from public.recurrencias where activa and proxima <= current_date order by proxima for update skip locked loop
    v_paso := case r.frecuencia when 'mensual' then interval '1 month' when 'trimestral' then interval '3 months' else interval '1 year' end;
    if r.tipo = 'factura' then
      select * into d from public.documentos where id = r.documento_id and empresa_id = r.empresa_id;
      if not found then update public.recurrencias set activa = false where id = r.id; continue; end if;
      insert into public.documentos (empresa_id, tipo, tercero_id, proyecto_id, fecha_emision, fecha_vencimiento, forma_pago, iban_cobro, notas)
      values (d.empresa_id, 'factura', d.tercero_id, d.proyecto_id, r.proxima,
              case when d.fecha_vencimiento is not null and d.fecha_emision is not null
                   then r.proxima + (d.fecha_vencimiento - d.fecha_emision) end,
              d.forma_pago, d.iban_cobro, d.notas)
      returning id into v_nuevo;
      v_cols := public._columnas_copiables('documento_lineas', array['id','documento_id']);
      execute format('insert into public.documento_lineas (%1$s, documento_id) select %1$s, $1 from public.documento_lineas where documento_id = $2 order by orden', v_cols)
        using v_nuevo, d.id;
    else
      v_cols := public._columnas_copiables('gastos', array['id','fecha','numero_factura','archivo_path','ocr_json','ocr_modelo','ocr_confianza',
                                                            'validado','validado_por','validado_at','created_by','created_at','updated_at']);
      execute format('insert into public.gastos (%1$s, fecha, validado) select %1$s, $1, false from public.gastos where id = $2 and empresa_id = $3 returning id', v_cols)
        into v_nuevo using r.proxima, r.gasto_id, r.empresa_id;
      if v_nuevo is null then update public.recurrencias set activa = false where id = r.id; continue; end if;
      v_cols := public._columnas_copiables('gastos_iva', array['id','gasto_id']);
      execute format('insert into public.gastos_iva (%1$s, gasto_id) select %1$s, $1 from public.gastos_iva where gasto_id = $2', v_cols)
        using v_nuevo, r.gasto_id;
    end if;
    v_mes := (date_trunc('month', r.proxima) + v_paso)::date;
    v_ult := extract(day from (v_mes + interval '1 month' - interval '1 day'))::integer;
    v_dia := coalesce(r.dia, extract(day from r.proxima)::integer);
    update public.recurrencias set ultima_generada = r.proxima, ultimo_creado_id = v_nuevo,
           proxima = v_mes + (least(v_dia, v_ult) - 1) where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.generar_recurrencias(text) from public;
grant execute on function public.generar_recurrencias(text) to anon, authenticated;
