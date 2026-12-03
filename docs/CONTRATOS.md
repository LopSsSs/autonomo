# CONTRATO TÉCNICO — LOPS ERP (léelo entero antes de escribir código)

App: Next.js 15 (App Router) + React 19 + TypeScript estricto + Tailwind 3 + Supabase. Interfaz 100 % en **español** (es-ES). Estilo **Liquid Glass de visionOS** (ver `src/app/globals.css`). Carpeta: `C:\dev\erp-autonomos`. Alias `@/` = `src/`.

## Reglas de trabajo (obligatorias)
- Escribe SOLO en las carpetas que se te asignan. No toques `globals.css`, `tailwind.config.ts`, `src/components/glass/*`, `src/components/providers/*`, `src/components/shell/*`, `src/lib/supabase/*`, `supabase/migrations/*` ni ficheros de otros módulos. Si falta algo en un fichero compartido, créalo en tu carpeta o descríbelo al final.
- Verifica con `npm run typecheck` (tsc). **NO ejecutes `next build` ni `next dev`** (otros trabajan a la vez y chocarían sobre `.next`). Para tests puros usa `npx vitest run <fichero>`.
- No hagas commits, push, despliegues ni cambios en Supabase (la base ya está lista y probada). No instales paquetes nuevos sin necesidad (ya están: @react-pdf/renderer, qrcode, pdf-lib, jszip, exceljs, idb, tesseract.js, zod, date-fns, lucide-react, clsx, tailwind-merge).
- Sin datos reales ni claves en el código. Código sin `any` salvo donde se indica; sin `console.log` sobrantes.
- Todo texto visible en español correcto con tildes. Importes con `eur()` de `@/lib/utils`; fechas con `fechaES()`; redondeo con `r2()`.
- Accesibilidad: botones con `aria-label` si son solo icono, foco visible, contraste suficiente. Móvil primero (la app es PWA).

## Componentes compartidos (`@/components/glass`)
`Button` (variant: glass|primary|ghost|danger; props loading, icon) · `IconButton` (label obligatorio) · `Input` · `Select` · `Textarea` · `Field` (label, hint, error) · `Card` · `Panel` · `Modal` (open,onClose,title,footer,size) · `Badge` (tone: ok|warn|bad|info|neutral) · `Chip` · `Tabs` · `Stat` · `Spinner` · `EmptyState` · `PageHeader` (title, subtitle, actions) · `ErrorBox`.
Clases CSS (globals.css): `glass`, `glass-card`, `glass-xl`, `glass-sheet`, `glass-btn`, `glass-btn-primary`, `glass-input`, `glass-chip`, `glass-badge`, `glass-table`, `glass-divider`, `texto-acento`, `num`, `logo-marca` (+ `--fondo`/`--tarjeta`: cabeza del conejo como marca de agua, úsala en tarjetas hero/vacías).
Toasts: `useToast()` de `@/components/providers/toast-provider` → `.ok(msg)` / `.error(msg)`.
Contexto: `useEmpresa()` y `useSupabase()` de `@/components/providers/empresa-provider` → `{ userId, email, rol, empresa, perfil, recargar }`. `empresa.id` es el `empresa_id` de TODAS las consultas. El cliente de Supabase va por RLS: nunca filtres "de más" por seguridad, pero SIEMPRE incluye `empresa_id` al insertar.
Páginas privadas viven en `src/app/(app)/<modulo>/` (layout con sesión+empresa ya hecho). Páginas son Client Components (`"use client"`) que consultan con `useSupabase()` salvo que se indique otra cosa.

## Base de datos (ya aplicada en Supabase; lee `supabase/migrations/0001_init.sql`, `0002_fiscal.sql`, `0003_*.sql`)
Tablas: `empresas`, `miembros`, `perfil_fiscal`, `epigrafes_iae`, `cuotas_autonomo`, `terceros` (tipo cliente|proveedor|ambos), `productos_servicios` (catálogo), `proyectos`, `tareas` (estado pendiente|en_curso|hecha, orden), `registros_tiempo`, `series_numeracion` (solo lectura), `documentos` (+ `documento_lineas`), `pagos`, `movimientos_banco`, `reglas_conciliacion`, `gastos` (+ `gastos_iva`), `bienes_inversion`, `enlaces_firma` (solo lectura), `audit_log`.
Vistas: `v_cobros_pendientes`, `v_alerta_347`, `v_cliente_360`, `v_libro_expedidas`, `v_libro_recibidas`, `v_libro_bienes`, `audit_logs`.
RPC (`sb.rpc(nombre, args)`):
- `crear_empresa(p_nif,p_razon_social,p_regimen,...)` → uuid
- `emitir_documento(p_doc)` → documento emitido (asigna nº correlativo, hash SHA-256 encadenado, QR, estado `enviada`). **Única vía de numerar/emitir.**
- `convertir_documento(p_origen, p_tipo)` → uuid de borrador nuevo (presupuesto→albarán→factura; el origen debe estar emitido)
- `crear_enlace_firma(p_doc)` → token (presupuesto emitido). Público: `presupuesto_publico(p_token)` jsonb y `responder_presupuesto(p_token,p_aceptar,p_nombre,p_nif,p_firma,p_ip,p_ua)` jsonb (ejecutables por `anon`).
- `configurar_serie(p_empresa,p_tipo,p_prefijo,p_anio)`; `retencion_sugerida(p_empresa,p_epigrafe,p_fecha)` → % (15, 7 nuevos autónomos año de alta+2, 1/2 agrícola, 0 empresarial)
- `regla_70(p_empresa,p_anio)` → {anio_referencia, ingresos_profesionales, ingresos_con_retencion, porcentaje_anterior, exento_130, porcentaje_actual}
- `modelo_303(p_empresa,p_anio,p_trim)`, `modelo_111(...)`, `modelo_347(p_empresa,p_anio)` (borradores SQL; el cálculo oficial de la app vive en `src/lib/fiscal`).
- `facturar_horas(p_documento,p_registros uuid[],p_iva)`, `sugerir_conciliacion(p_empresa,p_dias)`, `marcar_vencidas(p_empresa)`, `recalcular_estado_cobro(p_doc)`.
Reglas que impone la BD (la UI debe mostrarlas, no duplicarlas): documentos nacen en `borrador`; líneas calculan base/IVA/recargo/IRPF solas (`tipo_operacion`: general|exento|intracomunitaria_roi|inversion_sujeto_pasivo|no_sujeto → IVA 0); emitido ⇒ inmutable y no borrable (rectificativa `R-` con `rectifica_a_id` + `motivo_rectificacion`); fechas de serie no decrecientes; cobro/gasto en efectivo ≥ 1.000 € rechazado; gasto con `nif_receptor_presente=false` ⇒ `ticket_simplificado` ⇒ `iva_deducible=false`; categorías dietas/kilometraje exigen `justificacion`; categoría equipos con base > 3.005,06 ⇒ `es_bien_inversion`; `gastos.tipo_retencion` (profesional→modelo 111, alquiler→115); IVA por tipo en `gastos_iva` (0/4/10/21).
Estados de documento: borrador, enviada, aceptada, rechazada, pagada, parcialmente_pagada, vencida, anulada (solo presupuestos/albaranes).
Storage (buckets privados, ruta `<empresa_id>/...`): `tickets`, `logos`, `pdfs`.

## Propiedad de carpetas
- **Núcleo (LDR):** shell, auth, onboarding, componentes compartidos, PWA, integración.
- **fiscal-motor:** `src/lib/fiscal/**`, `src/lib/export/**`, `tests/fiscal/**`, `src/app/(app)/fiscal/**`, `src/features/fiscal/**`.
- **facturacion:** `src/app/(app)/facturacion/**`, `src/features/facturacion/**`, `src/app/p/**` (página pública de firma), `src/lib/pdf/**`.
- **gastos:** `src/app/(app)/gastos/**`, `src/features/gastos/**`, `src/lib/scanner/**`, `src/lib/offline/**`.
- **gestion:** `src/app/(app)/panel/**`, `clientes/**`, `cobros/**`, `proyectos/**`, `ajustes/**`, `src/features/{panel,clientes,cobros,proyectos,ajustes,catalogo}/**`.
