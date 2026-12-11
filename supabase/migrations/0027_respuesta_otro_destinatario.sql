-- 0027 · Responder a otro correo: cuando el cliente contesta «escribe a tal otra dirección», la respuesta aprobada sale a esa dirección.
--  · campana_respuestas.responder_a: destino alternativo (null = se contesta al remitente, como siempre).
--  · «enviar» entrega ese destino como «para»; con destino nuevo no se encadena con el correo original (es un correo nuevo).
--  · camp_tomar_respuesta también comprueba la lista de bajas contra el destino real.
alter table public.campana_respuestas
  add column if not exists responder_a text check (responder_a is null or length(responder_a) <= 254);

create or replace function public.camp_trabajo_respuestas(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v uuid := public.camp_empresa_token(p_token);
  prop jsonb;
begin
  prop := coalesce((select jsonb_agg(jsonb_build_object('id', id, 'de_email', de_email, 'de_nombre', de_nombre, 'asunto', asunto, 'texto', texto))
                      from (select * from public.campana_respuestas where empresa_id = v and propuesta_estado = 'pedida' order by created_at limit 5) s), '[]'::jsonb);
  return jsonb_build_object(
    'proponer', prop,
    'enviar', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'para', coalesce(nullif(responder_a, ''), de_email), 'asunto', asunto, 'texto', aprobada_texto,
                                                            'message_id', case when nullif(responder_a, '') is null then message_id else '' end,
                                                            'referencias', case when nullif(responder_a, '') is null then to_jsonb(referencias) else '[]'::jsonb end,
                                                            'cliente_texto', left(texto, 4000)))
                          from (select * from public.campana_respuestas where empresa_id = v and aprobada_texto is not null
                                   and enviada_at is null and envio_error is null and envio_tomado_at is null and envio_programado_at <= now() order by envio_programado_at limit 5) s), '[]'::jsonb),
    'ejemplos', case when jsonb_array_length(prop) = 0 then '[]'::jsonb
                     else coalesce((select jsonb_agg(jsonb_build_object('cliente', cliente, 'respuesta', respuesta))
                                      from (select * from public.campana_aprendizaje where empresa_id = v and activo order by created_at desc limit 150) s), '[]'::jsonb) end);
end $$;

create or replace function public.camp_tomar_respuesta(p_token text, p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); r public.campana_respuestas%rowtype; destino text;
begin
  select * into r from public.campana_respuestas where id = p_id and empresa_id = v for update;
  if not found or r.enviada_at is not null or r.envio_tomado_at is not null or r.aprobada_texto is null or r.envio_error is not null then return false; end if;
  if r.estado not in ('por_contestar','leida') then
    update public.campana_respuestas set envio_error = 'Ya estaba contestada o descartada: no se envía' where id = r.id; return false;
  end if;
  destino := lower(coalesce(nullif(r.responder_a, ''), r.de_email));
  if exists (select 1 from public.campana_bajas b where b.empresa_id = v and b.email in (destino, r.de_email)) then
    update public.campana_respuestas set envio_error = 'El contacto está en la lista de bajas: no se le contesta' where id = r.id; return false;
  end if;
  update public.campana_respuestas set envio_tomado_at = now() where id = r.id;
  return true;
end $$;
