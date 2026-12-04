# Auditoría de seguridad · 4-12-2026

Método: revisión de solo lectura con ECC `security-reviewer` (rutas API, migraciones, middleware, secretos, XSS, dependencias),
contraste con Gemini y `get_advisors` de Supabase. (El informe de DeepSeek-R1 se descartó: afirmaba que `empresas` y
`miembros` carecían de RLS, cosa falsa.) Las correcciones se aplicaron en `supabase/migrations/0005_endurecer_seguridad.sql`
(ya aplicada en el proyecto `lops-erp`) y en el código.

## Corregido

| Id | Hallazgo | Arreglo |
|---|---|---|
| A1 | Una línea de una factura emitida podía moverse a un borrador y falsear libros/modelos | Trigger `a0_linea_no_mover`: una línea no cambia de documento ni de empresa |
| A2 | Un admin podía hacerse owner, degradar/borrar al owner o dejar la empresa huérfana | Trigger `a0_miembros_guardar`: solo un owner nombra/retira owners y admins; siempre queda ≥1 owner |
| A3 | `/api/ocr` sin límite de uso ni exigir empresa (coste de la API) | RPC `ocr_registrar_uso()` (8/min, 150/día por usuario, solo miembros) + 429/403/503 en la ruta |
| M1 | Tamaño del archivo comprobado tras cargarlo en memoria | Rechazo por `Content-Length` antes de `formData()` |
| M2 | Redirección abierta tras el login (`?volver=//evil.com`) | Solo se admiten rutas internas |
| M3 | RPC pública de firma sin límites de longitud/formato | Límites de nombre/NIF/IP/firma y formato `data:image/png;base64,` en la función |
| M4 | `recalcular_estado_cobro` escribía en documentos de otra empresa | Comprueba pertenencia a la empresa del documento |
| M7 | Un miembro podía registrar tiempo a nombre de otro y bloquearle el cronómetro | Trigger: `user_id` = `auth.uid()` siempre |
| B1 | Sin cabeceras de seguridad | `X-Frame-Options`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` |
| V1 | Veri*factu: `ImporteTotal` y QR restaban la retención de IRPF | `_emitir_core` usa `total + retencion_irpf` (solo facturas emitidas desde ahora) |

Verificado tras aplicar: `crear_empresa` sigue funcionando, no se puede borrar al último owner, no se puede mover una
línea, el OCR corta en la 9.ª llamada por minuto y el borrado de empresa en cascada funciona (prueba con rollback).

## Pendiente / decisión tuya

- **Protección de contraseñas filtradas** (Supabase Auth): actívala a mano en el panel (acordado).
- **Dependencias** (`npm audit --omit=dev`: 2 altos, 3 moderados): `postcss` llega vía `next` 15.5.29 (ya es la última 15.x;
  solo afecta al build); `zod` <4.6.6 exige pasar a zod 4 (cambio incompatible; los límites en `/api/public/firmar` son
  pequeños); `uuid` viene de `exceljs`. Riesgo bajo; migrar zod cuando haya tiempo.
- **Límite por IP** en `/api/public/firmar` (la IP sale de `x-forwarded-for`): conviene un WAF/limitador del hosting.
- **Roles**: cualquier miembro puede emitir facturas y editar el perfil fiscal. Decisión de negocio (¿solo admin?).
- **B3-B11** (bajo): flag `app.emitiendo` frágil, campos de borrador editables, `notas` editables tras emitir, sin límite de
  empresas por usuario, `allowed_mime_types` en buckets, token de firma visible en `audit_log`, alinear nombres de migración
  (0003/0004 en repo ≠ nombres aplicados en Supabase) y `pg_temp` en los demás `search_path`.
- **Anon con RPC públicas** (`presupuesto_publico`, `responder_presupuesto`): es intencionado (enlace con token de 192 bits).
- **CSP completa**: solo se fija `frame-ancestors`; una CSP estricta necesita ajuste para tesseract.js/workers.
- **Clave de Anthropic**: solo en variables de entorno del servidor; el OCR real sigue SIN probar con la API (ver README).
