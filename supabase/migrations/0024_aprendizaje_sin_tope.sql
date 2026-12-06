-- 0024 · La IA aprende sin tope: se guardan todos los ejemplos y el trabajador elige los más parecidos al correo que llega.
--  · «ejemplos» entrega hasta 150 (antes 8), y solo cuando hay propuestas pendientes (así el sondeo normal no arrastra textos).
--  · «enviar» incluye el correo del cliente al que se contesta, para que cada respuesta aprobada y enviada quede como ejemplo.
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
    'enviar', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'para', de_email, 'asunto', asunto, 'texto', aprobada_texto,
                                                            'message_id', message_id, 'referencias', to_jsonb(referencias), 'cliente_texto', left(texto, 4000)))
                          from (select * from public.campana_respuestas where empresa_id = v and aprobada_texto is not null
                                   and enviada_at is null and envio_error is null and envio_tomado_at is null and envio_programado_at <= now() order by envio_programado_at limit 5) s), '[]'::jsonb),
    'ejemplos', case when jsonb_array_length(prop) = 0 then '[]'::jsonb
                     else coalesce((select jsonb_agg(jsonb_build_object('cliente', cliente, 'respuesta', respuesta))
                                      from (select * from public.campana_aprendizaje where empresa_id = v and activo order by created_at desc limit 150) s), '[]'::jsonb) end);
end $$;
