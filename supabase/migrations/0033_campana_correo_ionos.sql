-- 0033 · Configuración de cuenta de correo IONOS (SMTP + IMAP) aislada por empresa en Campañas.
-- Permite que cada usuario/empresa que se registre configure su propio buzón IONOS para enviar campañas
-- y leer respuestas/adjuntos sin compartir jamás las credenciales de otra empresa.

create table if not exists public.campana_correo_config (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  email_remitente text not null check (length(email_remitente) between 3 and 254),
  nombre_remitente text not null default '' check (length(nombre_remitente) <= 120),
  smtp_host text not null default 'smtp.ionos.es' check (length(smtp_host) between 3 and 200),
  smtp_port integer not null default 587 check (smtp_port between 1 and 65535),
  smtp_user text not null check (length(smtp_user) between 3 and 254),
  smtp_pass_enc text,
  imap_host text not null default 'imap.ionos.es' check (length(imap_host) between 3 and 200),
  imap_port integer not null default 993 check (imap_port between 1 and 65535),
  imap_user text not null default '' check (length(imap_user) <= 254),
  firma text not null default '' check (length(firma) <= 1000),
  verificado_at timestamptz,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.campana_correo_config enable row level security;

drop policy if exists campana_correo_config_select on public.campana_correo_config;
create policy campana_correo_config_select on public.campana_correo_config
  for select to authenticated
  using (public.es_miembro(empresa_id));

drop policy if exists campana_correo_config_insert on public.campana_correo_config;
create policy campana_correo_config_insert on public.campana_correo_config
  for insert to authenticated
  with check (public.puede_escribir_empresa(empresa_id));

drop policy if exists campana_correo_config_update on public.campana_correo_config;
create policy campana_correo_config_update on public.campana_correo_config
  for update to authenticated
  using (public.puede_escribir_empresa(empresa_id))
  with check (public.puede_escribir_empresa(empresa_id));

drop policy if exists campana_correo_config_delete on public.campana_correo_config;
create policy campana_correo_config_delete on public.campana_correo_config
  for delete to authenticated
  using (public.puede_escribir_empresa(empresa_id));
