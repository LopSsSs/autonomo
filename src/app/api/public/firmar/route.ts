import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { claveLimite, dentroDelLimite, ipCliente } from "@/lib/seguridad/limite";

export const dynamic = "force-dynamic";

const MAX_FIRMA = 600_000; // ~450 KB de PNG en base64

const Cuerpo = z.object({
  token: z.string().trim().min(10).max(200),
  aceptar: z.boolean(),
  nombre: z.string().trim().min(1).max(120),
  nif: z.string().trim().max(20).optional().default(""),
  firma: z
    .string()
    .max(MAX_FIRMA)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
    .nullable()
    .optional(),
});

const MENSAJES: Record<string, string> = {
  no_encontrado: "El enlace no es válido.",
  ya_respondido: "Este presupuesto ya fue respondido.",
  expirado: "El enlace ha caducado. Pide uno nuevo a quien te envió el presupuesto.",
  nombre_obligatorio: "Indica tu nombre completo.",
  firma_obligatoria: "Dibuja tu firma para aceptar el presupuesto.",
};

/** Respuesta pública de un presupuesto (aceptar/rechazar). Sin sesión: usa la clave anónima y la rpc `responder_presupuesto`. */
export async function POST(req: NextRequest) {
  // Límite: 10 respuestas por minuto y por IP (frena la prueba masiva de enlaces). Compartido entre instancias.
  const sbLimite = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (!(await dentroDelLimite((fn, args) => sbLimite.rpc(fn, args), claveLimite("/api/public/firmar", ipCliente(req.headers)), 10, 60))) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos seguidos. Espera un minuto." }, { status: 429, headers: { "Retry-After": "60" } });
  }
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Solicitud no válida." }, { status: 400 });
  }
  const p = Cuerpo.safeParse(json);
  if (!p.success) {
    return NextResponse.json({ ok: false, error: "Revisa los datos: nombre obligatorio y firma en formato válido." }, { status: 400 });
  }
  const { token, aceptar, nombre, nif, firma } = p.data;
  if (aceptar && !firma) {
    return NextResponse.json({ ok: false, error: MENSAJES.firma_obligatoria }, { status: 400 });
  }

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.rpc("responder_presupuesto", {
    p_token: token,
    p_aceptar: aceptar,
    p_nombre: nombre,
    p_nif: nif,
    p_firma: aceptar ? firma : null,
    p_ip: ipCliente(req.headers),
    p_ua: req.headers.get("user-agent")?.slice(0, 300) ?? null,
  });
  if (error) {
    return NextResponse.json({ ok: false, error: "No se pudo registrar la respuesta. Inténtalo de nuevo en unos minutos." }, { status: 502 });
  }
  const r = (data ?? {}) as { ok?: boolean; error?: string; estado?: string };
  if (!r.ok) {
    const clave = r.error ?? "";
    return NextResponse.json({ ok: false, error: MENSAJES[clave] ?? "No se pudo registrar la respuesta." }, { status: clave === "no_encontrado" ? 404 : 409 });
  }
  return NextResponse.json({ ok: true, estado: r.estado });
}
