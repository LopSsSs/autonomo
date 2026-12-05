-- 0013 · Storage: tipos MIME permitidos y tamaño máximo por bucket (acuerdo de la mesa autonomo-pro).
-- No destructiva: no toca archivos existentes, solo valida las subidas nuevas. SVG excluido en logos (riesgo XSS).
-- APLICADA en remoto el 05-12 con OK de David.
update storage.buckets set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','application/pdf'],
                           file_size_limit = 10485760 where id = 'tickets';
update storage.buckets set allowed_mime_types = array['image/png','image/jpeg','image/webp'],
                           file_size_limit = 2097152 where id = 'logos';
update storage.buckets set allowed_mime_types = array['application/pdf'],
                           file_size_limit = 10485760 where id = 'pdfs';
