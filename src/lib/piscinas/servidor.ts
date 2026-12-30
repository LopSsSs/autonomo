/** Comprobaciones comunes de las rutas de IA de «Piscinas»: clave, sesión, permiso y límite de uso. */
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MODO_DEMO } from "@/lib/demo/modo";
import { puedeEscribir, esRol } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";

export const error = (mensaje: string, status: number) => NextResponse.json({ error: mensaje }, { status });

export async function prepararIA(empresaId: unknown): Promise<{ sb: SupabaseClient; clave: string; empresaId: string } | { respuesta: NextResponse }> {
  if (MODO_DEMO) return { respuesta: error("La IA no está disponible en el modo demo.", 503) };
  const clave = process.env.PISCINAS_GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!clave) return { respuesta: error("Falta PISCINAS_GEMINI_API_KEY o GEMINI_API_KEY en el servidor.", 501) };
  const sb = (await createClient()) as unknown as SupabaseClient;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { respuesta: error("Sesión no válida", 401) };
  if (typeof empresaId !== "string" || !/^[0-9a-f-]{36}$/i.test(empresaId)) return { respuesta: error("Petición no válida", 400) };
  const { data: m } = await sb.from("miembros").select("rol").eq("user_id", user.id).eq("empresa_id", empresaId).maybeSingle();
  const rol = (m as { rol?: unknown } | null)?.rol;
  if (!esRol(rol) || !puedeEscribir(rol)) return { respuesta: error("No tienes permiso para usar la IA en esta empresa.", 403) };
  // Límite propio por usuario (8 por minuto, 150 al día), separado del OCR. Usa la función de la migración 0017.
  for (const [sufijo, max, segundos] of [["min", 8, 60], ["dia", 150, 86400]] as const) {
    const { data: dentro, error: e } = await sb.rpc("limite_peticion", { p_clave: `piscinas-${sufijo}:${user.id}`, p_max: max, p_ventana_seg: segundos });
    if (e) return { respuesta: error("La IA no está disponible ahora mismo.", 503) };
    if (!dentro) return { respuesta: error(sufijo === "dia" ? "Límite diario de consultas alcanzado." : "Demasiadas consultas seguidas: espera un minuto.", 429) };
  }
  return { sb, clave, empresaId };
}
