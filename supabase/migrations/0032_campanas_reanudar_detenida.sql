-- 0032 · Permite reanudar campañas detenidas: devuelve a «pendiente» los envíos quitados al detener
-- (sin tocar los que se quitaron por ya haber recibido un envío real en otra campaña) y reactiva la campaña.

create or replace function public.camp_accion(p_campana uuid, p_accion text) returns text
language plpgsql security definer set search_path = public as $$
declare c public.campanas%rowtype; v_nuevo text; v_hechos integer;
begin
  select * into c from public.campanas where id = p_campana for update;
  if not found or not public.puede_escribir_empresa(c.empresa_id) then raise exception 'Campaña inexistente' using errcode = '42501'; end if;
  if p_accion = 'reanudar' and c.estado = 'detenida' then
    if c.gate_aprobado_at is not null then
      v_nuevo := 'en_marcha';
    else
      select count(*) into v_hechos from public.campana_envios
       where campana_id = c.id and estado in ('enviado','simulado','error','rebote','incierto');
      v_nuevo := case when v_hechos >= 10 then 'revision' else 'gate' end;
    end if;
  else
    v_nuevo := case
      when p_accion = 'iniciar' and c.estado = 'borrador' then 'gate'
      when p_accion = 'reanudar' and c.estado = 'pausada' then (case when c.gate_aprobado_at is null then 'gate' else 'en_marcha' end)
      when p_accion = 'aprobar' and c.estado = 'revision' then 'en_marcha'
      when p_accion = 'pausar' and c.estado in ('gate','revision','en_marcha') then 'pausada'
      when p_accion = 'detener' and c.estado not in ('terminada','detenida') then 'detenida'
    end;
  end if;
  if v_nuevo is null then raise exception 'No se puede «%» una campaña en estado «%»', p_accion, c.estado; end if;

  if p_accion = 'reanudar' and c.estado = 'detenida' then
    update public.campana_envios
       set estado = 'pendiente'
     where campana_id = c.id and estado = 'quitado' and error is null and tomado_at is null;
  end if;

  update public.campanas set estado = v_nuevo,
    motivo_pausa = case when v_nuevo = 'pausada' then 'Pausada a mano' else null end,
    iniciada_at = coalesce(iniciada_at, case when v_nuevo in ('gate','en_marcha') then now() end),
    gate_aprobado_at = case when p_accion = 'aprobar' then now() else gate_aprobado_at end,
    gate_aprobado_por = case when p_accion = 'aprobar' then auth.uid() else gate_aprobado_por end,
    terminada_at = case when v_nuevo = 'detenida' then now() when p_accion = 'reanudar' then null else terminada_at end
  where id = c.id;

  if v_nuevo = 'detenida' then
    update public.campana_envios set estado = 'quitado' where campana_id = c.id and estado = 'pendiente';
  end if;
  return v_nuevo;
end $$;
