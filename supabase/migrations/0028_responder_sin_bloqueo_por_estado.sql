-- 0028 · Contestar mensajes no se bloquea por el estado: una respuesta aprobada a mano siempre sale.
-- (El freno «ya contestada o descartada» servía para los envíos masivos de captación, no para contestar a un cliente.)
-- Sigue frenándose si el destino está en la lista de bajas o si ya se envió/tomó.
create or replace function public.camp_tomar_respuesta(p_token text, p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); r public.campana_respuestas%rowtype; destino text;
begin
  select * into r from public.campana_respuestas where id = p_id and empresa_id = v for update;
  if not found or r.enviada_at is not null or r.envio_tomado_at is not null or r.aprobada_texto is null or r.envio_error is not null then return false; end if;
  destino := lower(coalesce(nullif(r.responder_a, ''), r.de_email));
  if exists (select 1 from public.campana_bajas b where b.empresa_id = v and b.email in (destino, r.de_email)) then
    update public.campana_respuestas set envio_error = 'El contacto está en la lista de bajas: no se le contesta' where id = r.id; return false;
  end if;
  update public.campana_respuestas set envio_tomado_at = now() where id = r.id;
  return true;
end $$;
