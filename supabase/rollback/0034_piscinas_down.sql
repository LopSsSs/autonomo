-- Deshace 0034_piscinas.sql. ¡BORRA todos los datos de la pestaña «Piscinas»! No toca nada más.
-- Está fuera de supabase/migrations a propósito: solo se ejecuta a mano.
-- Los archivos del bucket «piscinas» hay que vaciarlos antes desde el panel de Supabase (Storage),
-- y el bucket se elimina también desde allí (Supabase no permite borrar objetos de storage por SQL).

drop policy if exists piscinas_fotos_select on storage.objects;
drop policy if exists piscinas_fotos_insert on storage.objects;
drop policy if exists piscinas_fotos_delete on storage.objects;

drop table if exists public.piscina_mensajes;
drop table if exists public.piscina_fotos;
drop table if exists public.piscina_averias;
drop table if exists public.piscina_partes;
drop table if exists public.piscina_pasos;
drop table if exists public.piscina_equipos;
drop table if exists public.piscina_obras;
