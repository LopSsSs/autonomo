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

## Auditoría autonomo-pro · 05-12
| Punto | Medida | Estado |
|---|---|---|
| Rol asesor | `puede_escribir_empresa()` en 32 políticas insert/update, 9 de Storage y 4 funciones SECURITY DEFINER (0012, 0014) | Listo en local, sin aplicar |
| Subidas | `allowed_mime_types` y `file_size_limit` en tickets, logos (sin SVG) y pdfs (0013) | Listo en local, sin aplicar |
| Fuerza bruta en enlaces públicos | `limite_peticion` (0017): 10/min por IP resumida con SHA-256, con respaldo en memoria | Listo en local, sin aplicar |
| Cron | `CRON_SECRET` con `timingSafeEqual` sobre SHA-256 y token del trabajador en BD (0015) | Listo en local, sin aplicar |
| Borradores | Guardado transaccional con `FOR UPDATE`, bloqueo de documentos emitidos y rechazo de líneas ajenas (0016) | Listo en local, sin aplicar |
| Cabeceras | HSTS y COOP; CSP Report-Only | En código, sin desplegar |
| Modo demo | Solo `NODE_ENV=development` y `NEXT_PUBLIC_DEMO=1`; carpeta `.next-demo` | En código |
| Red Team DeepSeek | Ronda 1: APROBADO, pero solo leyó las migraciones 0011-0014. Ronda 2 dirigida en curso. | — |
Nota: `x-forwarded-for` lo fija el proxy de Netlify; fuera de Netlify podría falsificarse (el límite sería por petición, no por IP real).

### Segunda tanda 05-12
| Punto | Medida | Estado |
|---|---|---|
| IP para el límite | `ipCliente()`: primero `x-nf-client-connection-ip` (Netlify) y después el ÚLTIMO salto de `x-forwarded-for`; solo caracteres de IP | Corregido (fallo señalado por DeepSeek en la ronda 2) |
| Email | `/api/compartir/email`: sesión obligatoria, documento leído por RLS, asesor bloqueado, texto compuesto en el servidor, enlaces solo `…/storage/v1/object/sign/` del propio proyecto, cabeceras sin CR/LF, 20 envíos/h por usuario, historial (0020) sin cuerpo | En código; 0020 sin aplicar |
| Recurrencias | `generar_recurrencias` SECURITY DEFINER con token del trabajador; columnas dinámicas con `quote_ident`; FK compuestas `(id, empresa_id)` contra plantillas de otra empresa; facturas solo como borrador | En código; 0019 sin aplicar |
| XML AEAT | Rechazo de DTD/entidades y referencias numéricas acotadas | Hecho, con tests |
| Tipado | 0 `any` (eliminados 7 heredados en layout, proveedor y ajustes); ESLint con `no-explicit-any: error` y 0 avisos | Hecho |
| Red Team DeepSeek | Ronda 2: RECHAZADO (límite por IP), corregido. Ronda 3 sobre email, 0019, 0020, ipCliente y respuesta.ts: **APROBADO**. Su análisis es superficial (no cita líneas y atribuye `req.ip` al código): no sustituye una auditoría humana. | — |
