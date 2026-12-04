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
