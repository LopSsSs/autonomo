/**
 * GET /api/campanas/correo-config?empresaId=<uuid>
 * POST /api/campanas/correo-config  (guardar y/o probar conexión SMTP + IMAP contra IONOS)
 *
 * Aislamiento multi-empresa: cada empresa configura y prueba su propio buzón IONOS.
 * La contraseña se cifra en el servidor con AES-256-GCM y nunca se devuelve al navegador.
 */
import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { createClient } from "@/lib/supabase/server";
import type { ConfigCorreoIonos } from "@/lib/campanas/correo-config";
import { cifrarSecreto, descifrarSecreto } from "@/lib/campanas/correo-crypto";

export const runtime = "nodejs";
export const maxDuration = 30;

function esTablaInexistente(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /campana_correo_config/i.test(err.message ?? "");
}

type FilaBd = {
  empresa_id: string;
  email_remitente: string;
  nombre_remitente: string;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_pass_enc: string | null;
  imap_host: string;
  imap_port: number;
  imap_user: string;
  firma: string;
  verificado_at: string | null;
};

function aConfigPublica(f: FilaBd): ConfigCorreoIonos {
  return {
    emailRemitente: f.email_remitente,
    nombreRemitente: f.nombre_remitente,
    smtpHost: f.smtp_host,
    smtpPort: Number(f.smtp_port) || 587,
    smtpUser: f.smtp_user,
    imapHost: f.imap_host,
    imapPort: Number(f.imap_port) || 993,
    imapUser: f.imap_user || f.smtp_user,
    firma: f.firma,
    tienePassword: Boolean(f.smtp_pass_enc),
    verificadoAt: f.verificado_at,
  };
}

async function probarSmtpYImap(opts: {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  imapHost: string;
  imapPort: number;
  imapUser: string;
  password: string;
}): Promise<{ smtpOk: boolean; imapOk: boolean; detalleError?: string }> {
  let smtpOk = false;
  let imapOk = false;
  const errores: string[] = [];

  try {
    const transporter = nodemailer.createTransport({
      host: opts.smtpHost,
      port: opts.smtpPort,
      secure: opts.smtpPort === 465,
      requireTLS: opts.smtpPort === 587,
      auth: { user: opts.smtpUser, pass: opts.password },
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
    });
    await transporter.verify();
    smtpOk = true;
  } catch (e) {
    errores.push(`SMTP (${opts.smtpHost}:${opts.smtpPort}): ${e instanceof Error ? e.message : "error de conexión"}`);
  }

  const imap = new ImapFlow({
    host: opts.imapHost,
    port: opts.imapPort,
    secure: opts.imapPort === 993,
    auth: { user: opts.imapUser || opts.smtpUser, pass: opts.password },
    logger: false,
    socketTimeout: 12_000,
  });
  let errSocket: Error | null = null;
  imap.on("error", (err: Error) => {
    errSocket = err;
  });
  try {
    await imap.connect();
    if (errSocket) throw errSocket;
    imapOk = true;
  } catch (e) {
    errores.push(`IMAP (${opts.imapHost}:${opts.imapPort}): ${e instanceof Error ? e.message : "error de conexión"}`);
  } finally {
    await imap.logout().catch(() => imap.close());
  }

  return { smtpOk, imapOk, detalleError: errores.length ? errores.join(" · ") : undefined };
}

export async function GET(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  const empresaId = new URL(req.url).searchParams.get("empresaId")?.trim();
  if (!empresaId) return NextResponse.json({ error: "Falta empresaId" }, { status: 400 });

  const { data, error } = await sb
    .from("campana_correo_config")
    .select("*")
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (error) {
    if (esTablaInexistente(error)) {
      return NextResponse.json({ configurada: false, config: null, tablaPendiente: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ configurada: false, config: null, tablaPendiente: false });
  }

  const cfg = aConfigPublica(data as FilaBd);
  return NextResponse.json({
    configurada: Boolean(cfg.emailRemitente && cfg.smtpUser && cfg.tienePassword),
    config: cfg,
    tablaPendiente: false,
  });
}

type BodyGuardar = {
  empresaId: string;
  emailRemitente: string;
  nombreRemitente?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  password?: string;
  imapHost?: string;
  imapPort?: number;
  imapUser?: string;
  firma?: string;
  probar?: boolean;
};

export async function POST(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  let body: BodyGuardar;
  try {
    body = (await req.json()) as BodyGuardar;
  } catch {
    return NextResponse.json({ error: "JSON no válido" }, { status: 400 });
  }

  const empresaId = (body.empresaId || "").trim();
  const emailRemitente = (body.emailRemitente || "").trim().toLowerCase();
  const smtpUser = (body.smtpUser || emailRemitente).trim().toLowerCase();
  const imapUser = (body.imapUser || smtpUser).trim().toLowerCase();
  const smtpHost = (body.smtpHost || "smtp.ionos.es").trim();
  const smtpPort = Number(body.smtpPort) || 587;
  const imapHost = (body.imapHost || "imap.ionos.es").trim();
  const imapPort = Number(body.imapPort) || 993;
  const nombreRemitente = (body.nombreRemitente || "").trim().slice(0, 120);
  const firma = (body.firma || "").trim().slice(0, 1000);

  if (!empresaId) return NextResponse.json({ error: "Falta empresaId" }, { status: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(emailRemitente)) {
    return NextResponse.json({ error: "Introduce un email IONOS válido." }, { status: 400 });
  }

  // Leer fila existente (si hay) para reutilizar contraseña guardada si el usuario no la cambió
  let passExistenteEnc: string | null = null;
  let tablaPendiente = false;
  const { data: prev, error: ePrev } = await sb
    .from("campana_correo_config")
    .select("smtp_pass_enc")
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (ePrev) {
    if (esTablaInexistente(ePrev)) tablaPendiente = true;
    else return NextResponse.json({ error: ePrev.message }, { status: 500 });
  } else if (prev) {
    passExistenteEnc = (prev as { smtp_pass_enc: string | null }).smtp_pass_enc;
  }

  const passwordPlana = body.password?.trim() || descifrarSecreto(passExistenteEnc) || "";
  let verificadoAt: string | null = null;
  let prueba: { smtpOk: boolean; imapOk: boolean; detalleError?: string } | null = null;

  if (body.probar) {
    if (!passwordPlana) {
      return NextResponse.json({ error: "Introduce la contraseña de tu buzón IONOS para probar la conexión." }, { status: 400 });
    }
    prueba = await probarSmtpYImap({ smtpHost, smtpPort, smtpUser, imapHost, imapPort, imapUser, password: passwordPlana });
    if (prueba.smtpOk && prueba.imapOk) {
      verificadoAt = new Date().toISOString();
    } else {
      return NextResponse.json({ ok: false, prueba, error: prueba.detalleError || "No se pudo conectar con IONOS" }, { status: 422 });
    }
  }

  const passEncFinal = body.password?.trim() ? cifrarSecreto(body.password.trim()) : passExistenteEnc;

  if (!tablaPendiente) {
    const fila = {
      empresa_id: empresaId,
      email_remitente: emailRemitente,
      nombre_remitente: nombreRemitente,
      smtp_host: smtpHost,
      smtp_port: smtpPort,
      smtp_user: smtpUser,
      smtp_pass_enc: passEncFinal,
      imap_host: imapHost,
      imap_port: imapPort,
      imap_user: imapUser,
      firma,
      ...(verificadoAt ? { verificado_at: verificadoAt } : {}),
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    };
    const { error: eUp } = await sb.from("campana_correo_config").upsert(fila, { onConflict: "empresa_id" });
    if (eUp) {
      if (esTablaInexistente(eUp)) {
        tablaPendiente = true;
      } else {
        return NextResponse.json({ error: eUp.message }, { status: 500 });
      }
    }
  }

  const config: ConfigCorreoIonos = {
    emailRemitente,
    nombreRemitente,
    smtpHost,
    smtpPort,
    smtpUser,
    imapHost,
    imapPort,
    imapUser,
    firma,
    tienePassword: Boolean(passEncFinal || body.password?.trim()),
    verificadoAt,
  };

  return NextResponse.json({ ok: true, config, prueba, tablaPendiente });
}
