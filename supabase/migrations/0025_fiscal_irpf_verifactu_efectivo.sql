-- 0025 · Fiscal: % deducible de IRPF independiente del IVA, solo modalidad VERI*FACTU y efectivo como aviso.

-- 1) Porcentaje deducible en IRPF aparte del de IVA (turismo 50 % IVA / 0 % IRPF; suministros 30 % × m² …).
--    null = el mismo que `deducible_pct` (que sigue siendo el % de IVA), así los gastos existentes no cambian.
alter table public.gastos
  add column if not exists deducible_irpf_pct numeric(5,2) check (deducible_irpf_pct is null or deducible_irpf_pct between 0 and 100);
comment on column public.gastos.deducible_irpf_pct is
  'Porcentaje deducible en IRPF si difiere del de IVA (deducible_pct). null = igual que deducible_pct.';

-- 2) Efectivo ≥ 1.000 €: ya no bloquea el registro (el gasto o cobro ocurrió igual); la app lo avisa como riesgo de sanción
--    (Ley 7/2012 art. 7). Se mantienen el resto de reglas del gasto.
create or replace function public.trg_gasto_reglas() returns trigger
language plpgsql set search_path = public as $$
begin
  if not new.nif_receptor_presente then new.tipo_documento := 'ticket_simplificado'; end if;
  if new.tipo_documento = 'ticket_simplificado' then new.iva_deducible := false; end if;
  if new.categoria::text in ('dietas','kilometraje') and coalesce(trim(new.justificacion),'') = '' then
    raise exception 'Los gastos de dietas o kilometraje exigen justificación (motivo, lugar y fecha)';
  end if;
  if new.categoria::text = 'equipos' and new.base_imponible > 3005.06 then new.es_bien_inversion := true; end if;
  return new;
end $$;
drop trigger if exists b_pago_efectivo on public.pagos;
drop function if exists public.trg_pago_efectivo();

-- 3) Solo VERI*FACTU (RD 1007/2023): se retira la modalidad NO VERI*FACTU, que exigiría firma XAdES de cada registro y
--    registro de eventos encadenado. Las empresas pasan a «verifactu» y el valor por defecto también.
update public.empresas set sif_modo = 'verifactu' where sif_modo <> 'verifactu';
alter table public.empresas alter column sif_modo set default 'verifactu';
alter table public.empresas drop constraint if exists empresas_sif_modo_chk;
alter table public.empresas add constraint empresas_sif_modo_chk check (sif_modo = 'verifactu');

create or replace function public.vf_configurar(p_empresa uuid, p_modo text, p_entorno text) returns public.empresas
language plpgsql security definer set search_path = public as $$
declare e public.empresas%rowtype; c public.vf_certificados%rowtype;
begin
  if not public.es_admin(p_empresa) then raise exception 'Solo el titular o un administrador'; end if;
  if p_modo <> 'verifactu' or p_entorno not in ('produccion','pruebas') then
    raise exception 'Valores no válidos: el sistema solo funciona en modalidad VERI*FACTU';
  end if;
  select * into e from public.empresas where id = p_empresa for update;
  select * into c from public.vf_certificados where empresa_id = p_empresa;
  if not found then raise exception 'Suba primero el certificado electrónico'; end if;
  if c.valido_hasta is not null and c.valido_hasta < now() then raise exception 'El certificado está caducado'; end if;
  update public.empresas set sif_modo = 'verifactu', sif_entorno = p_entorno where id = p_empresa returning * into e;
  return e;
end $$;
revoke execute on function public.vf_configurar(uuid, text, text) from public, anon;
grant execute on function public.vf_configurar(uuid, text, text) to authenticated;
