<p align="center"><img src="docs/img/banner.svg" alt="Autónomo" width="100%"></p>

<p align="center"><img alt="Next.js" src="https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white?style=flat-square"> <img alt="Supabase" src="https://img.shields.io/badge/Supabase-BD%20%2B%20Auth-3ecf8e?logo=supabase&logoColor=white?style=flat-square"> <img alt="PWA" src="https://img.shields.io/badge/PWA-instalable-5a0fc8?logo=pwa&logoColor=white?style=flat-square"> <img alt="OCR" src="https://img.shields.io/badge/OCR-facturas%20con%20IA-8e75b2?style=flat-square"></p>

# Autónomo

En producción: https://app-autonomo.netlify.app

PWA de facturación, gastos y fiscalidad para autónomos y pymes de España (Next.js 15 · React 19 · Tailwind · Supabase). Estilo Liquid Glass.

## Arrancar
- Doble clic en `INICIAR-AUTONOMO.bat` (compila si hace falta y abre http://localhost:3000), o `npm run build && npm run start`.
- Desarrollo: `npm run dev`. Tests: `npm test`. Tipos: `npm run typecheck`.
- Variables en `.env.local` (URL y clave pública de Supabase). Opcional: `ANTHROPIC_API_KEY` en el servidor activa el OCR con IA; sin ella se usa Tesseract en el navegador.

## Cuenta demo (datos ficticios)
Cuenta de demostración `demo@lops-erp.app` (empresa «Estudio Demo LOPS») bloqueada el 04-12-2026 con contraseña aleatoria. Crea tu propia cuenta en /registro.

## Base de datos
Supabase `autonomo` (eu-west-1). Migraciones en `supabase/migrations` (0001–0004), aplicadas y probadas. Numeración correlativa, hash SHA-256 encadenado (Veri*factu), inmutabilidad de facturas emitidas y RLS por empresa.

## Documentación
`docs/CONTRATOS.md` (arquitectura y reglas) · `docs/PROGRESO.md` (estado).