-- 0020 · Historial de documentos enviados por email desde la app (/api/compartir/email).
-- Guarda destinatario, asunto, proveedor y resultado; nunca el cuerpo ni credenciales. Solo lectura para el asesor.
-- Requiere 0012 (puede_escribir_empresa). APLICADA en remoto el 05-12 con OK de David.
create table if not exists public.envios_email (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  documento_id uuid not null,
  para text not null check (length(para) between 3 and 254),
  asunto text not null check (length(asunto) <= 200),
  proveedor text not null check (proveedor in ('resend','smtp')),
  estado text not null check (estado in ('enviado','error')),
  id_externo text check (length(id_externo) <= 200),
  error text check (length(error) <= 300),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (documento_id, empresa_id) references public.documentos(id, empresa_id) on delete cascade
);
create index if not exists envios_email_doc_idx on public.envios_email(documento_id, created_at desc);

alter table public.envios_email enable row level security;
drop policy if exists envios_email_select on public.envios_email;
create policy envios_email_select on public.envios_email for select using (public.es_miembro(empresa_id));
-- Solo altas (el historial no se edita ni se borra desde la app) y siempre a nombre de quien envía.
drop policy if exists envios_email_insert on public.envios_email;
create policy envios_email_insert on public.envios_email for insert
  with check (public.puede_escribir_empresa(empresa_id) and created_by = auth.uid());
