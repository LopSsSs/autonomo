-- 0011 · Rol «asesor» (gestoría): solo lectura y exportación.
-- Va sola en su migración: un valor nuevo de enum no puede usarse en la misma transacción en que se crea.
-- Los permisos (políticas y funciones) se ajustan en 0012.
-- APLICADA en remoto el 05-12 con OK de David.
alter type public.rol_miembro add value if not exists 'asesor';
