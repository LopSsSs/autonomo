# PROGRESO (actualizar al avanzar)
- [x] BD Supabase `lops-erp` (vbmdbagfwdzcmkrqiyth): migraciones 0001–0003 aplicadas y probadas.
- [x] Logo cabeza (public/logo.png), tokens Liquid Glass, componentes glass, shell, supabase libs, middleware, PWA base.
- [ ] Auth + onboarding + (app)/layout (LDR)
- [ ] fiscal-motor · facturacion · gastos · gestion (delegados en paralelo)
- [ ] Integración: typecheck, build, E2E en navegador, capturas, usuario demo + datos
- [ ] Enviar app a David (capturas + enlace local + credenciales demo)

## Delegados lanzados (02-12, via hablar_con_claude en segundo plano)
- fiscal-motor: task klj9m64xi · facturacion: task kdnly3oll · gastos: task k78366gsv · gestion: task k0zo30x8q
- Cuando terminen: typecheck global, npm run build, E2E con navegador, usuario demo + datos, capturas, enviar a David.

## Demo (02-12)
- Usuario demo: demo@lops-erp.app — bloqueada 04-12-2026, contraseña aleatoria (empresa 'Estudio Demo LOPS', id 09b4a0ba-3141-4d23-831f-9db630b60d10; 15 documentos, 5 gastos, 1 proyecto)
- Token firma presupuesto pendiente (prueba pública /p/<token>): 44dc37f85f4e2221e86bdcf807f98e9927949569be6bc39a
- Hecho por LDR: auth (login/registro), onboarding, (app)/layout, iconos PWA.

## Estado 02-12 (tras 1.ª tanda)
- OK y verificado en navegador: login, (app)/layout, panel con datos reales (KPIs, gráfico), carcasa Liquid Glass. typecheck 0 errores. Servidor: `npm run dev` (localhost:3000). IMPORTANTE: PowerShell 5.1 escribe BOM con Set-Content -Encoding utf8: usar [IO.File]::WriteAllText(path, txt, (New-Object Text.UTF8Encoding $false)).
- Los 4 delegados cayeron por api_error a mitad. Existen: src/lib/fiscal/* (types, iva, irpf, anual, plazos, retenciones, amortizacion, index; tests/fiscal/iva.test.ts), src/features/facturacion/* (editor, líneas, totales, firma, cobro...; FALTAN las páginas app/(app)/facturacion/**, app/p/[token], app/api/public/firmar), src/lib/pdf/documento-pdf.tsx, src/features/panel/* (+panel/page.tsx), src/lib/scanner/{parse-ticket,tipos}.ts.
- GASTOS COMPLETO (02-12, reanudado): src/app/(app)/gastos/page.tsx + src/features/gastos/{gastos-view,revision-gasto,editar-gasto,expense-scanner-button,cola-pendiente,visor-pdf,use-cola-offline,guardar,reglas,campos}, src/lib/scanner/{ocr,imagen,pixeles,pdf,estructurado,parse-ticket,tipos}, src/lib/offline/queue.ts, src/app/api/ocr/route.ts (501 sin ANTHROPIC_API_KEY; modelo por ANTHROPIC_OCR_MODEL, defecto claude-sonnet-5-5). tests/gastos: 62 tests OK. Pendiente de probar en navegador (login demo) y con una clave real para /api/ocr.
- FALTAN: páginas facturacion (lista, nuevo, [id]), p/[token] + api firmar, fiscal (page, export libros/zip, modelos 303/130/111/115/390/347/100 restantes), clientes, cobros (+parsers), proyectos, ajustes.

## Cierre 03-12
- Todos los módulos creados; typecheck 0 errores; build de producción OK (20 rutas); 196 tests verdes; verificado en navegador: login, panel, facturación, firma pública, gastos, fiscal, proyectos.
- Pendiente de revisión humana: validar huella Veri*factu contra la especificación AEAT vigente (envío/firma XML a AEAT NO implementado), probar OCR con clave real, activar 'leaked password protection' en Supabase Auth, desplegar (no hecho).

## Sala autonomo-pro · 05-12 (rendimiento, seguridad y rol asesor) — SIN push, SIN deploy, SIN migraciones remotas
- Rendimiento:
  - Auth con `getClaims()` (ES256 + JWKS en caché) en middleware y layout.
  - Caché SWR en memoria aislada por usuario+empresa+vista+filtros (`src/lib/cache-vistas.ts`, `src/lib/use-vista.ts`) en panel, facturación, gastos, fiscal, clientes y cobros.
    - Se purga al cerrar sesión o cambiar de empresa.
    - Cada escritura a PostgREST la caduca (`esMutacion` en `src/lib/supabase/client.ts`).
    - Las búsquedas esperan 200 ms (debounce).
  - Facturación: 1 consulta con `terceros(nombre),pagos(importe)` embebidos (antes 5.000 terceros + 5.000 cobros).
  - /fiscal: 1 sola ronda con `documento_lineas(...)` y `gastos_iva(...)` embebidos.
  - Borradores: RPC atómica `guardar_borrador_documento` (0016) con respaldo por pasos si no existe (PGRST202).
- Seguridad:
  - Rol `asesor` (0011, 0012, 0014): lee y exporta; no escribe por RLS ni por las funciones SECURITY DEFINER.
  - MIME y tamaño en Storage (0013).
  - Límite de peticiones compartido (0017) en /api/public/firmar.
  - Cabeceras HSTS y COOP; CSP completa en modo Report-Only.
- Cron diario `/api/cron/vencidas` (0015 + `netlify/functions/cron-vencidas.mts`):
  - Exige `CRON_SECRET`, comparado con timingSafeEqual.
  - Necesita la variable en Netlify y la migración 0015.
- Modo demo local `npm run dev:demo` (puerto 3001):
  - Entra sin login, con datos de ejemplo en memoria, y no toca Supabase.
  - Solo con `next dev`; imposible en un build de producción.
- Tests: 330 → 360 en verde; typecheck 0 errores.
- Migraciones listas en local, pendientes del OK de David para aplicar EN ORDEN: 0011 → 0017 (0011 sola, en su propia transacción).
- Pendiente:
  - `resumen_panel`.
  - Paginación del listado de facturas.
  - pdfjs antes del OCR.
  - VERI*FACTU F2/R5.
  - UI y tipos del asesor.
  - Facturas recurrentes.
  - Email (Resend/SMTP).
  - Playwright E2E.
  - ESLint.
  - CSP en modo bloqueo.

## Sala autonomo-pro · 05-12 noche (cierre de fases) — SIN push, SIN deploy, SIN migraciones remotas
- Fase 1:
  - Panel = Fiscal: el IVA del trimestre y el 347 salen del mismo motor (`resumenPanelFiscal`), con test de cuadre.
  - Listado de facturas por tandas (100 en pantalla y 2.000 por consulta, con «Cargar más antiguos»).
- Fase 2:
  - Texto nativo de PDF con pdfjs-dist antes de la IA o el OCR (`src/lib/scanner/texto-pdf.ts`, motor genérico `MotorLectura`).
  - F2/R5 y rectificativa por sustitución (0018).
  - Aviso de NO VERI*FACTU en producción y validación del productor.
- Fase 3:
  - Rol asesor en la interfaz: distintivo, acciones de escritura ocultas y editor bloqueado.
  - Facturas y gastos recurrentes (0019, cron diario, componente `Recurrencia`).
  - Email con Resend/SMTP y respaldo mailto (0020 de historial).
- Fase 4:
  - IP fiable para el límite y blindaje XXE del XML.
  - ESLint (0 avisos, 0 `any`).
  - Playwright E2E contra el modo demo (`npm run e2e`, 7 pruebas).
  - Compilación de producción OK (`NEXT_DIST_DIR=.next-build npm run build`).
- Verificación: `tsc` 0 · `eslint` 0 · vitest **391** (antes 330) · e2e 7/7 · build OK.
- Migraciones listas, EN ORDEN y pendientes del OK de David: 0011 (sola) → 0012 → 0013 → 0014 → 0015 → 0016 → 0017 → 0018 → 0019 → 0020.
- Variables nuevas en Netlify (cuando se despliegue): `CRON_SECRET`; opcionalmente `EMAIL_REMITENTE` + `RESEND_API_KEY` (o `SMTP_*`).
- Pendiente:
  - CSP en modo bloqueo, tras comprobar en producción que no hay avisos.
  - Firma XAdES para NO VERI*FACTU.
  - Probar F2/R5 en el entorno de pruebas de la AEAT.
  - OK visual de David.
- Revisión de Gemini (05-12), corregida:
  - 0018: el tope de 3.000 € se comprueba después de recalcular y sobre el importe IVA incluido; el NIF vacío ya no bloquea las simplificadas; parche de una sola línea, independiente de CRLF; se añade 0016 a los prerrequisitos.
  - Editor: «Cliente» opcional en las simplificadas, avisos fuera del `<label>` con buen contraste, aviso de la rectificación por sustitución.
  - Recurrencias: selector sin ocupar todo el ancho, nota visible, «Quitar» con confirmación, carga por botón, `role="alert"`.
- **05-12, OK de David («ok a todo menos a lo visual»):**
  - Migraciones 0011→0021 APLICADAS en Supabase (0021: revoca a anon los ayudantes de permisos).
  - `CRON_SECRET` añadida en Netlify.
  - Commit d948074 subido a main (deploy automático).
  - El estilo cristal pendiente (globals.css y HazLaser) se ha REVERTIDO y queda como estaba; copia en el scratchpad de la sesión.
  - Sin Resend/SMTP configurado: el email usa el respaldo mailto.

## 06-12 noche · auditoría fiscal, segunda tanda (commit local, SIN push ni deploy)
- Corregido: gasto IRPF con % distinto del de IVA; dieta en efectivo y kilometraje no deducen; devolución de saldo en el 4T si se pide;
  cuotas a compensar y originales de rectificativas con 4 años de datos; exención del 130 el año de alta; RETA desde el mes de alta;
  347 sin cuotas de autónomo, tasas ni no afectos; equipos > 300 € se amortizan (y se borra la ficha si dejan de serlo);
  efectivo >= 1.000 € avisa sin bloquear; fechas de domiciliación; respuesta «Anulada», emparejamiento de lotes, errores XML locales e IDOtro de VERI*FACTU.
- Verificación: tsc 0 · eslint 0 · vitest 501 · build OK.
- Pendiente (migración o dato nuevo): F2 limitada a 400 €; bienes/servicios para 349 (S/I) y E5/E2; tipos F3/R2/R3/R4; subsanación S/X;
  referencia catastral del 180; fecha de pago para 111/115; retención del 7 % en SQL; casillas completas y prorrata del 303/390;
  amortización por días y tabla oficial; topes diarios de dietas; vista v_libro_expedidas y RPC modelo_303 antiguas.
- Pendiente (gestoría): si las ventas propias con retención van en el 347; subclaves del 190.
