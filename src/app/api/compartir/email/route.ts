import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { CuerpoEnvio, enlacePermitido, enviarEmail, proveedorConfigurado } from "@/lib/email/enviar";
import { claveLimite, dentroDelLimite } from "@/lib/seguridad/limite";
import { mensajeCompartir } from "@/features/facturacion/compartir";
import type { Documento, Tercero } from "@/features/facturacion/tipos";
import type { Empresa } from "@/components/providers/empresa-provider";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/**
 * Envía un documento por email con el proveedor configurado (Resend o SMTP).
 * - Requiere sesión; el documento se lee con RLS (solo miembros de su empresa) y el rol «asesor» no envía.
 * - El asunto y el cuerpo los compone el servidor a partir del documento: no es un relé de mensajes libres.
 * - Solo admite enlaces firmados del Storage del propio proyecto.
 * - 20 envíos por hora y usuario. Sin proveedor responde 501 y el navegador abre el programa de correo (mailto).
 * - Guarda el historial en `envios_email` (migración 0020) si existe; nunca registra direcciones en los logs.
 */
export async function POST(req: NextRequest) {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getClaims();
  const uid = auth?.claims?.sub;
  if (!uid) return NextResponse.json({ error: "Inicia sesión de nuevo." }, { status: 401 });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 });
  }
  const p = CuerpoEnvio.safeParse(json);
  if (!p.success) return NextResponse.json({ error: "Revisa el email del destinatario." }, { status: 400 });
  const { documento_id, para, enlace } = p.data;
  if (!enlacePermitido(enlace, process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    return NextResponse.json({ error: "Enlace del PDF no válido." }, { status: 400 });
  }
  if (!proveedorConfigurado()) return NextResponse.json({ error: "sin_proveedor" }, { status: 501 });

  const { data: doc } = await sb.from("documentos").select("*").eq("id", documento_id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Documento no encontrado." }, { status: 404 });
  const d = doc as Documento & { empresa_id: string; tercero_id: string | null };
  const [{ data: miembro }, { data: empresa }, { data: cliente }] = await Promise.all([
    sb.from("miembros").select("rol").eq("empresa_id", d.empresa_id).eq("user_id", uid).maybeSingle(),
    sb.from("empresas").select("*").eq("id", d.empresa_id).single(),
    d.tercero_id ? sb.from("terceros").select("*").eq("id", d.tercero_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const rol = (miembro as { rol?: string } | null)?.rol;
  if (!rol || rol === "asesor") return NextResponse.json({ error: "Tu rol no permite enviar documentos." }, { status: 403 });
  if (!empresa) return NextResponse.json({ error: "Empresa no encontrada." }, { status: 404 });

  if (!(await dentroDelLimite((fn, args) => sb.rpc(fn, args), claveLimite("/api/compartir/email", uid), 20, 3600))) {
    return NextResponse.json({ error: "Has enviado muchos correos seguidos. Espera un rato." }, { status: 429, headers: { "Retry-After": "600" } });
  }

  const e = empresa as Empresa;
  const { asunto, cuerpo } = mensajeCompartir(d, e, (cliente as Tercero | null) ?? null, enlace);
  let r: Awaited<ReturnType<typeof enviarEmail>>;
  try {
    r = await enviarEmail({ para, asunto, cuerpo, responderA: e.email, remitenteNombre: e.nombre_comercial || e.razon_social });
  } catch {
    return NextResponse.json({ error: "sin_proveedor" }, { status: 501 });
  }
  // Historial (si la tabla aún no existe, el envío no se resiente).
  await sb.from("envios_email").insert({
    empresa_id: d.empresa_id, documento_id, para, asunto, proveedor: r.proveedor,
    estado: r.ok ? "enviado" : "error", id_externo: r.ok ? r.idExterno : null, error: r.ok ? null : r.error,
  });
  if (!r.ok) return NextResponse.json({ error: "El proveedor de correo rechazó el envío. Prueba de nuevo o envíalo desde tu correo." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
