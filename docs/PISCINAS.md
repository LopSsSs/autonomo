# Pestaña «Piscinas»

Módulo independiente. Comparte solo sesión, empresa, permisos y la carcasa de la app.

## Puesta en marcha (una vez)
1. Supabase → SQL Editor: ejecutar `supabase/migrations/0034_piscinas.sql`.
2. Comprobar que `PISCINAS_GEMINI_API_KEY` (o `GEMINI_API_KEY` como respaldo) está en Netlify y en `.env.local` para probar en local. Opcional: `PISCINAS_GEMINI_MODEL` (por defecto `gemini-2.5-flash`, con `gemini-3.5-flash-lite` de reserva).
3. Desplegar. La pestaña está en el menú «Más» (móvil) y en la barra lateral (escritorio).

Deshacer: `supabase/rollback/0034_piscinas_down.sql` (borra los datos de Piscinas; vaciar antes el bucket `piscinas`).

## Dónde está cada cosa
| Fase | Archivos |
|---|---|
| a) Datos y rutas | `supabase/migrations/0034_piscinas.sql`, `supabase/rollback/`, `src/lib/piscinas/{tipos,calculos,checklist,validacion,servicio}.ts`, `src/app/(app)/piscinas/` |
| b) Obras | `src/features/piscinas/{piscinas-view,ficha-obra,form-obra,comun}.tsx` |
| c) Checklist y equipos | `src/features/piscinas/tab-montaje.tsx` |
| d) Calculadora, partes, fotos, IA | `src/features/piscinas/{calculadora,tab-partes,fotos,estimar-foto,chat}.tsx`, `src/lib/piscinas/{estimacion,gemini,prompts,asistente,servidor,resumen}.ts`, `src/app/api/piscinas/` |
| e) Averías y exportación | `src/features/piscinas/{tab-averias,exportar,pdf-obra}.tsx` |

Archivos previos modificados: `nav.ts` (entrada de menú), `lib/demo/datos.ts` (datos de ejemplo, solo desarrollo), `.env.example`.
Sin dependencias nuevas.

## Probar en local
- Sin base de datos: `npm run dev:demo` → http://localhost:3001/piscinas (la IA y las fotos no funcionan en demo).
- Con Supabase: `npm run dev` tras aplicar la migración.
- Tests: `npx vitest run tests/piscinas` · todo: `npm test` · móvil: `npx playwright test e2e/piscinas.spec.ts`.

## Supuestos
- Riñón y forma libre usan factores aproximados (0,75 y 0,8 de largo × ancho).
- Filtración recomendada: 1,5 renovaciones al día (configurable en la calculadora).
- El rango del volumen por foto es como mínimo ±10 % con referencia y ±35 % sin ella.
- El PDF incluye como máximo 8 fotos.
