# Autónomo

En producción: https://app-autonomo.netlify.app

PWA de facturación, gastos y fiscalidad para autónomos y pymes de España (Next.js 15 · React 19 · Tailwind · Supabase). Estilo Liquid Glass.

## Arrancar
- Doble clic en `INICIAR-AUTONOMO.bat` (compila si hace falta y abre http://localhost:3000), o `npm run build && npm run start`.
- Desarrollo: `npm run dev`. Tests: `npm test`. Tipos: `npm run typecheck`.
- Variables en `.env.local` (URL y clave pública de Supabase). Opcional: `ANTHROPIC_API_KEY` en el servidor activa el OCR con IA; sin ella se usa Tesseract en el navegador.

## Cuenta demo (datos ficticios)
`demo@lops-erp.app` / `LopsDemo-2026!` — empresa «Estudio Demo LOPS». Crea tu propia cuenta en /registro para usarla de verdad.

## Base de datos
Supabase `autonomo` (eu-west-1). Migraciones en `supabase/migrations` (0001–0004), aplicadas y probadas. Numeración correlativa, hash SHA-256 encadenado (Veri*factu), inmutabilidad de facturas emitidas y RLS por empresa.

## Documentación
`docs/CONTRATOS.md` (arquitectura y reglas) · `docs/PROGRESO.md` (estado).