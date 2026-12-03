# LOPS ERP — Árbol de directorios (Fase 1)

Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + Supabase. Los ficheros marcados ✔ ya existen tras la Fase 1.

```
erp-autonomos/
├─ public/
│  ├─ logo.jpg                         ✔ logo LOPS (el fondo sustituye a la planta); logo.png/svg recortado cuando se tenga
│  ├─ manifest.webmanifest             PWA instalable (Fase 2)
│  └─ icons/                           iconos 192/512 + maskable (Fase 2)
├─ referencia/
│  └─ ui_referencia.jpg                ✔ captura "Leafora" de la que se extrae el design system
├─ supabase/
│  ├─ migrations/
│  │  └─ 0001_init.sql                 ✔ esquema, RLS, numeración, Veri*factu, audit, fiscal
│  ├─ functions/                       Edge Functions (Fase 4–5)
│  │  ├─ ocr-ticket/                   visión + salida estructurada → gastos (con validación humana)
│  │  ├─ enviar-factura/               PDF + email
│  │  └─ marcar-vencidas/              cron diario
│  ├─ seed.sql                         datos de demo (Fase 2)
│  └─ config.toml
├─ src/
│  ├─ app/
│  │  ├─ globals.css                   ✔ design tokens
│  │  ├─ layout.tsx                    fuentes, <html class="dark">, grano global
│  │  ├─ (auth)/login · registro · recuperar
│  │  ├─ (onboarding)/empresa          alta con crear_empresa()
│  │  ├─ (app)/
│  │  │  ├─ layout.tsx                 shell: barra lateral/superior + nav inferior flotante móvil
│  │  │  ├─ panel/                     resumen: ingresos vs gastos, beneficio real, vencidas
│  │  │  ├─ facturacion/               presupuestos · albaranes · facturas · rectificativas
│  │  │  ├─ gastos/                    lista, captura por cámara, verificación OCR
│  │  │  ├─ cobros/                    pendientes/vencidas, recordatorios, conciliación
│  │  │  ├─ fiscal/                    303 · 130 · 111 · 347, exportaciones
│  │  │  ├─ clientes/                  CRM 360°
│  │  │  ├─ proyectos/                 proyectos, tareas Kanban, cronómetro
│  │  │  └─ ajustes/                   empresa, series, usuarios, IBAN, logo
│  │  └─ api/                          route handlers (PDF, exportaciones CSV/Excel)
│  ├─ components/
│  │  ├─ ui/                           shadcn/ui (button, input, dialog, table…)
│  │  ├─ glass/                        Panel, Card, NavFlotante, Chip, LogoFondo, Grano
│  │  └─ shared/                       Moneda, FechaES, EstadoBadge, Vacio, Cargando
│  ├─ features/
│  │  ├─ facturacion/                  formularios, líneas, totales, PDF (@react-pdf/renderer), QR
│  │  ├─ gastos/                       captura, OCR, categorías
│  │  ├─ fiscal/                       informes modelos y exportación
│  │  ├─ banco/                        importadores CSV/Norma 43, conciliación
│  │  ├─ clientes/ · proyectos/ · tiempo/
│  ├─ lib/
│  │  ├─ supabase/                     client.ts · server.ts · middleware.ts
│  │  ├─ fiscal/                       iva.ts · irpf.ts · redondeo.ts (espejo del SQL, para vista previa)
│  │  ├─ nif.ts                        validación DNI/NIE/CIF
│  │  └─ utils.ts
│  ├─ types/database.ts                tipos generados de Supabase
│  └─ middleware.ts                    sesión y rutas protegidas
├─ tests/
│  ├─ sql/                             pgTAP: numeración sin saltos, inmutabilidad, hash, RLS entre empresas
│  ├─ unit/                            cálculo fiscal, parsers CSV/N43
│  └─ e2e/                             Playwright: presupuesto → albarán → factura → cobro
├─ tailwind.config.ts                  ✔ tokens
├─ components.json · next.config.ts · tsconfig.json · postcss.config.mjs · package.json
├─ .env.example                        NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY (nunca la service_role en cliente)
└─ fase1/ARBOL.md                      ✔ este documento
```
