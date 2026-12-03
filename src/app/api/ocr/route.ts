/**
 * POST /api/ocr — lectura de un ticket/factura (PDF o imagen) con la API de Claude y salida estructurada.
 * Opcional: sin ANTHROPIC_API_KEY responde 501 y el cliente usa tesseract.js en el navegador.
 * Solo usuarios con sesión. No se guarda nada en el servidor: el archivo viaja en memoria hasta la API.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ESQUEMA_GASTO, PROMPT_EXTRACCION, salidaATicket, validarSalidaClaude } from "@/lib/scanner/estructurado";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
type TipoMedia = (typeof TIPOS)[number];
const MODELO = process.env.ANTHROPIC_OCR_MODEL || "claude-sonnet-5-5";

interface RespuestaMensajes {
  stop_reason?: string;
  content?: { type: string; text?: string }[];
}

export async function POST(req: Request) {
  const clave = process.env.ANTHROPIC_API_KEY;
  if (!clave) {
    return NextResponse.json({ error: "Lectura con IA no configurada" }, { status: 501 });
  }

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  let archivo: File | null = null;
  try {
    const f = (await req.formData()).get("file");
    archivo = f instanceof File ? f : null;
  } catch {
    return NextResponse.json({ error: "Petición no válida" }, { status: 400 });
  }
  if (!archivo) return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });
  if (archivo.size === 0 || archivo.size > MAX_BYTES) {
    return NextResponse.json({ error: "El archivo debe pesar menos de 10 MB" }, { status: 413 });
  }
  const tipo = archivo.type as TipoMedia;
  if (!TIPOS.includes(tipo)) return NextResponse.json({ error: "Formato no admitido" }, { status: 415 });

  const datos = Buffer.from(await archivo.arrayBuffer()).toString("base64");
  const bloque =
    tipo === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: tipo, data: datos } }
      : { type: "image", source: { type: "base64", media_type: tipo, data: datos } };

  let respuesta: Response;
  try {
    respuesta = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": clave, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 4096,
        output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA_GASTO } },
        messages: [{ role: "user", content: [bloque, { type: "text", text: PROMPT_EXTRACCION }] }],
      }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch {
    return NextResponse.json({ error: "No se pudo contactar con el servicio de lectura" }, { status: 502 });
  }
  if (!respuesta.ok) {
    return NextResponse.json({ error: "El servicio de lectura rechazó la petición" }, { status: 502 });
  }

  const cuerpo = (await respuesta.json()) as RespuestaMensajes;
  if (cuerpo.stop_reason === "refusal") {
    return NextResponse.json({ error: "El documento no se pudo procesar" }, { status: 422 });
  }
  const texto = cuerpo.content?.find((b) => b.type === "text")?.text;
  let bruto: unknown = null;
  try {
    bruto = texto ? JSON.parse(texto) : null;
  } catch {
    bruto = null;
  }
  const salida = validarSalidaClaude(bruto);
  if (!salida) return NextResponse.json({ error: "Respuesta de lectura no válida" }, { status: 502 });

  const estructurado = salidaATicket(salida);
  return NextResponse.json({ confianza: estructurado.confianza ?? 0, modelo: MODELO, estructurado });
}
