/**
 * Modo demo local: la app entra sin login y con datos de ejemplo en memoria (no toca Supabase).
 * SOLO se activa con `next dev` y NEXT_PUBLIC_DEMO=1 (script `npm run dev:demo`). En cualquier build de
 * producción (Netlify) NODE_ENV es "production" y esto es false en compilación: el código demo ni se ejecuta.
 */
export const MODO_DEMO = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_DEMO === "1";
