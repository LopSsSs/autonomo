import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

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

function ipCliente(req: NextRequest): string | null {
  const reenviada = req.headers.get("x-forwarded-for");
  if (reenviada) return reenviada.split(",")[0].trim().slice(0, 64) || null;
  return req.headers.get("x-real-ip")?.trim().slice(0, 64) || null;
}

/** Respuesta pública de un presupuesto (aceptar/rechazar). Sin sesión: usa la clave anónima y la rpc `responder_presupuesto`. */
export async function POST(req: NextRequest) {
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
    p_ip: ipCliente(req),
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
