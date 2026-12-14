-- Marcas del buzón (leído / contestado desde Outlook u otro programa), ahora en los dos sentidos:
-- leído en el buzón → 'leida'; vuelto a marcar como no leído → 'por_contestar'; \Answered → 'contestada'.
-- Una respuesta ya 'contestada' o 'descartada' nunca se toca.
create or replace function public.camp_marcas(p_token text, p_marcas jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v uuid := public.camp_empresa_token(p_token); f jsonb; n integer := 0; k integer; nuevo text;
begin
  for f in select * from jsonb_array_elements(coalesce(p_marcas, '[]'::jsonb)) loop
    nuevo := case when (f->>'contestada')::boolean then 'contestada'
                  when (f->>'leida')::boolean then 'leida'
                  else 'por_contestar' end;
    update public.campana_respuestas
       set estado = nuevo, updated_at = now()
     where empresa_id = v and message_id = f->>'message_id' and estado in ('por_contestar','leida') and estado <> nuevo;
    get diagnostics k = row_count; n := n + k;
  end loop;
  return n;
end $$;
