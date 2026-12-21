/**
 * GET /api/campanas/adjuntos?respuestaId=<uuid>&sincronizar=1
 * Lista los adjuntos PDF guardados en Supabase Storage para una respuesta de campaña y, si se solicita
 * (o aún no hay ninguno y hay credenciales IMAP en el servidor), busca el correo real en el buzón IMAP
 * y descarga sus adjuntos PDF al bucket privado `pdfs/<empresa_id>/respuestas/<respuesta_id>/`.
 */
import { NextResponse } from "next/server";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createClient } from "@/lib/supabase/server";
import { nombreArchivoSeguro } from "@/lib/utils";
import { carpetaRespuesta, listarAdjuntosRespuesta } from "@/lib/adjuntos/storage";
import { descifrarSecreto } from "@/lib/campanas/correo-crypto";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES_PDF = 10 * 1024 * 1024; // 10 MB (límite del bucket `pdfs` en 0013_storage_mime.sql)

type ConfigImap = {
  host: string;
  port: number;
  secure: boolean;
  auth: { user: string; pass: string };
  logger: false;
  socketTimeout: number;
};

function configImapGlobal(): ConfigImap | null {
  const user = (process.env.IMAP_USER || process.env.SMTP_USER || "").trim();
  const pass = (process.env.IMAP_PASS || process.env.SMTP_PASS || "").trim();
  if (!user || !pass) return null;
  return {
    host: (process.env.IMAP_HOST || "imap.ionos.es").trim(),
    port: Number(process.env.IMAP_PORT) || 993,
    secure: true,
    auth: { user, pass },
    logger: false as const,
    socketTimeout: 30_000,
  };
}

type AdjuntoExtraido = { nombre: string; contenido: Buffer };

async function descargarPdfsDesdeImap(cfg: ConfigImap, messageId: string | null, deEmail: string): Promise<AdjuntoExtraido[]> {

  const cliente = new ImapFlow(cfg);
  let errorSocket: Error | null = null;
  cliente.on("error", (err: Error) => {
    errorSocket = err;
  });

  const encontrados: AdjuntoExtraido[] = [];
  try {
    await cliente.connect();
    const lock = await cliente.getMailboxLock("INBOX", { readOnly: true });
    try {
      let uids: number[] = [];
      if (messageId) {
        const res = await cliente.search({ header: { "message-id": messageId } }, { uid: true });
        if (Array.isArray(res) && res.length) uids = res;
      }
      if (!uids.length && deEmail) {
        const res = await cliente.search({ from: deEmail }, { uid: true });
        if (Array.isArray(res) && res.length) uids = res.slice(-5);
      }
      if (!uids.length) return [];

      for await (const msg of cliente.fetch(uids, { uid: true, source: true }, { uid: true })) {
        if (!msg.source) continue;
        const parsed = await simpleParser(msg.source);
        for (const att of parsed.attachments ?? []) {
          const nombre = att.filename || "adjunto.pdf";
          const esPdf =
            att.contentType === "application/pdf" ||
            nombre.toLowerCase().endsWith(".pdf");
          if (!esPdf || !att.content || att.content.length === 0 || att.content.length > MAX_BYTES_PDF) {
            continue;
          }
          encontrados.push({ nombre, contenido: att.content });
        }
      }
    } finally {
      lock.release();
    }
    if (errorSocket) throw errorSocket;
    return encontrados;
  } finally {
    await cliente.logout().catch(() => cliente.close());
  }
}

export async function GET(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  const url = new URL(req.url);
  const respuestaId = url.searchParams.get("respuestaId")?.trim();
  const sincronizar = url.searchParams.get("sincronizar") === "1";

  if (!respuestaId) {
    return NextResponse.json({ error: "Falta respuestaId" }, { status: 400 });
  }

  const { data: resp, error: eResp } = await sb
    .from("campana_respuestas")
    .select("id,empresa_id,message_id,de_email,asunto")
    .eq("id", respuestaId)
    .maybeSingle();

  if (eResp || !resp) {
    return NextResponse.json({ error: "Respuesta no encontrada" }, { status: 404 });
  }

  const fila = resp as { id: string; empresa_id: string; message_id: string | null; de_email: string; asunto: string | null };

  // 1. Buscar credenciales IMAP propias de esta empresa (aislamiento multi-tenant).
  let cfgImap: ConfigImap | null = null;
  const { data: cfgEmpresa } = await sb
    .from("campana_correo_config")
    .select("imap_host,imap_port,imap_user,smtp_user,smtp_pass_enc")
    .eq("empresa_id", fila.empresa_id)
    .maybeSingle();

  if (cfgEmpresa) {
    const c = cfgEmpresa as {
      imap_host: string;
      imap_port: number;
      imap_user: string;
      smtp_user: string;
      smtp_pass_enc: string | null;
    };
    const pass = descifrarSecreto(c.smtp_pass_enc);
    const userImap = (c.imap_user || c.smtp_user || "").trim();
    if (userImap && pass) {
      cfgImap = {
        host: c.imap_host || "imap.ionos.es",
        port: Number(c.imap_port) || 993,
        secure: Number(c.imap_port || 993) === 993,
        auth: { user: userImap, pass },
        logger: false as const,
        socketTimeout: 30_000,
      };
    }
  } else {
    // Respaldo solo si esta empresa tiene trabajador propio registrado (evita exponer el buzón global a empresas nuevas).
    const { data: trab } = await sb
      .from("campana_trabajador")
      .select("latido_at")
      .eq("empresa_id", fila.empresa_id)
      .maybeSingle();
    if (trab && (trab as { latido_at: string | null }).latido_at) {
      cfgImap = configImapGlobal();
    }
  }

  const imapOk = Boolean(cfgImap);
  let archivos = await listarAdjuntosRespuesta(sb, fila.empresa_id, fila.id);
  let sincronizado = false;
  let aviso: string | undefined;

  if (cfgImap && (sincronizar || archivos.length === 0)) {
    try {
      const descargados = await descargarPdfsDesdeImap(cfgImap, fila.message_id, fila.de_email);
      const carpeta = carpetaRespuesta(fila.empresa_id, fila.id);
      for (const adj of descargados) {
        const limpio = nombreArchivoSeguro(adj.nombre);
        const nombreFinal = limpio.toLowerCase().endsWith(".pdf") ? limpio : `${limpio}.pdf`;
        await sb.storage.from("pdfs").upload(`${carpeta}/${nombreFinal}`, adj.contenido, {
          contentType: "application/pdf",
          upsert: true,
        });
      }
      sincronizado = true;
      if (descargados.length > 0) {
        archivos = await listarAdjuntosRespuesta(sb, fila.empresa_id, fila.id);
      }
    } catch (e) {
      aviso = e instanceof Error ? `No se pudo leer el buzón IMAP: ${e.message}` : "Error al consultar el buzón IMAP";
    }
  } else if (sincronizar && !imapOk) {
    aviso = "Configura tu correo IONOS en Campañas → Ajustes para sincronizar adjuntos del buzón automáticamente.";
  }

  return NextResponse.json({
    archivos,
    imapConfigurado: imapOk,
    sincronizado,
    aviso,
  });
}
