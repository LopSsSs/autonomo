-- 0029 · Guardar también las respuestas que no vienen de la dirección exacta a la que se escribió.
-- Antes camp_guardar_respuesta solo aceptaba un correo si (a) el remitente era EXACTAMENTE una dirección de la campaña o
-- (b) su In-Reply-To/References apuntaba a un Message-ID que enviamos nosotros. Se perdían en silencio (sin rastro en la app):
--   · la persona que contesta desde otra dirección de la misma empresa (p. ej. un compañero al que reenvían el correo);
--   · los servidores de empresa (Exchange…) que reescriben el In-Reply-To con un id interno;
--   · los gestores de tickets que contestan sin In-Reply-To y con un prefijo en el asunto.
-- Ahora también se acepta si:
--   (c) el asunto CONTIENE el asunto de un correo que enviamos (así «Re: …», «RV: …» o un prefijo de ticket no lo esconden), o
--   (d) el dominio del remitente es el de un contacto al que escribimos (salvo proveedores de correo gratuito).
-- Todo lo demás sigue ignorándose (correo ajeno a la campaña).
create or replace function public.camp_guardar_respuesta(p_token text, p_r jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v uuid := public.camp_empresa_token(p_token); v_id uuid; v_nuevo boolean;
  v_de text := lower(coalesce(p_r->>'de_email', ''));
  v_dom text := split_part(lower(coalesce(p_r->>'de_email', '')), '@', 2);
  v_asunto text := lower(coalesce(p_r->>'asunto', ''));
  v_gratuitos constant text[] := array[
    'gmail.com','googlemail.com','hotmail.com','hotmail.es','outlook.com','outlook.es','live.com','msn.com','yahoo.com','yahoo.es',
    'icloud.com','me.com','telefonica.net','movistar.es','terra.es','ono.com','proton.me','protonmail.com','gmx.com','gmx.es','aol.com'];
begin
  if not exists (select 1 from public.campana_envios e where e.empresa_id = v and e.estado in ('enviado','simulado','incierto')
                   and (e.email = v_de
                        or (e.message_id is not null and (e.message_id = p_r->>'in_reply_to'
                            or e.message_id in (select jsonb_array_elements_text(coalesce(p_r->'referencias', '[]'::jsonb)))))
                        or (v_dom <> '' and not (v_dom = any(v_gratuitos)) and split_part(e.email, '@', 2) = v_dom)))
     and not (length(v_asunto) >= 20 and exists (
           select 1 from (select distinct lower(e2.asunto) as a from public.campana_envios e2
                           where e2.empresa_id = v and e2.estado in ('enviado','simulado','incierto') and length(e2.asunto) >= 20) s
            where position(s.a in v_asunto) > 0)) then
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
