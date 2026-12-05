/**
 * Envío de documentos por email desde el servidor.
 * Proveedor según configuración (nunca se registran direcciones ni contenidos en los logs):
 *   1) Resend (RESEND_API_KEY + EMAIL_REMITENTE)
 *   2) SMTP   (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS + EMAIL_REMITENTE)
 *   3) ninguno → el cliente abre su programa de correo (mailto)
 */
import { z } from "zod";

export type Proveedor = "resend" | "smtp";
export type Mensaje = { para: string; asunto: string; cuerpo: string; responderA: string | null; remitenteNombre: string };
export type Resultado = { ok: true; proveedor: Proveedor; idExterno: string | null } | { ok: false; proveedor: Proveedor; error: string };
type Env = Record<string, string | undefined>;

/** Sin saltos de línea en cabeceras (evita la inyección de cabeceras) y longitud acotada. */
export const limpiarCabecera = (s: string, max = 200) => s.replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

/** Solo enlaces firmados del Storage del propio proyecto: el remitente no puede usarse para difundir otros enlaces. */
export function enlacePermitido(url: string, supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false;
  try {
    const u = new URL(url);
    const base = new URL(supabaseUrl);
    return u.protocol === "https:" && u.host === base.host && u.pathname.startsWith("/storage/v1/object/sign/");
  } catch {
    return false;
  }
}

/** Lo que envía el navegador: el texto lo compone el servidor (la ruta no sirve para mandar mensajes libres). */
export const CuerpoEnvio = z.object({
  documento_id: z.string().uuid(),
  para: z.string().trim().email().max(254),
  enlace: z.string().url().max(2000),
});

export function proveedorConfigurado(env: Env = process.env): Proveedor | null {
  if (!env.EMAIL_REMITENTE || !z.string().email().safeParse(env.EMAIL_REMITENTE).success) return null;
  if (env.RESEND_API_KEY) return "resend";
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) return "smtp";
  return null;
}

/** «Nombre <correo>» con el nombre saneado (sin comillas ni símbolos que rompan la cabecera). */
const remitente = (nombre: string, correo: string) => `${limpiarCabecera(nombre, 80).replace(/["<>]/g, "")} <${correo}>`;

export async function enviarEmail(m: Mensaje, env: Env = process.env, f: typeof fetch = fetch): Promise<Resultado> {
  const proveedor = proveedorConfigurado(env);
  if (!proveedor) throw new Error("Sin proveedor de email configurado");
  const desde = remitente(m.remitenteNombre, env.EMAIL_REMITENTE!);
  const asunto = limpiarCabecera(m.asunto);
  if (proveedor === "resend") {
    const r = await f("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: desde, to: [m.para], subject: asunto, text: m.cuerpo, ...(m.responderA ? { reply_to: m.responderA } : {}) }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
    return r.ok ? { ok: true, proveedor, idExterno: j.id ?? null } : { ok: false, proveedor, error: `Resend HTTP ${r.status}` };
  }
  const nodemailer = await import("nodemailer");
  const puerto = Number(env.SMTP_PORT ?? 587);
  const t = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: puerto,
    secure: puerto === 465,
    requireTLS: puerto !== 465, // nunca en claro
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10_000,
  });
  try {
    const info = await t.sendMail({ from: desde, to: m.para, subject: asunto, text: m.cuerpo, ...(m.responderA ? { replyTo: m.responderA } : {}) });
    return { ok: true, proveedor, idExterno: info.messageId ?? null };
  } catch (e) {
    const codigo = (e as { code?: string }).code;
    return { ok: false, proveedor, error: `SMTP ${codigo ?? "error"}` };
  }
}
