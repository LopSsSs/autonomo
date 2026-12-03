/**
 * Llamada a la API de Claude para leer un ticket/factura (PDF nativo, PDF escaneado o imagen) con salida estructurada.
 * Compartido por /api/ocr y por scripts/test-ocr.ts, para que la prueba local ejecute el mismo código que producción.
 * Solo servidor / scripts: usa la clave de API, que nunca debe llegar al navegador.
 */
import { ESQUEMA_GASTO, PROMPT_EXTRACCION, salidaATicket, validarSalidaClaude, type EstructuradoTicket } from "./estructurado";

export const TIPOS_OCR = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type TipoOcr = (typeof TIPOS_OCR)[number];
export const MODELO_OCR_POR_DEFECTO = "claude-sonnet-5-5";
export const URL_MENSAJES = "https://api.anthropic.com/v1/messages";

export type ResultadoClaudeOcr =
  | { ok: true; modelo: string; confianza: number; estructurado: EstructuradoTicket }
  | { ok: false; status: number; error: string; detalle?: string };

interface RespuestaMensajes {
  stop_reason?: string;
  content?: { type: string; text?: string }[];
  error?: { type?: string; message?: string };
}

export function esTipoOcr(t: string): t is TipoOcr {
  return (TIPOS_OCR as readonly string[]).includes(t);
}

/** Deduce el tipo por extensión (para el script de prueba). */
export function tipoPorExtension(ruta: string): TipoOcr | null {
  const e = ruta.toLowerCase().split(".").pop() ?? "";
  if (e === "pdf") return "application/pdf";
  if (e === "jpg" || e === "jpeg") return "image/jpeg";
  if (e === "png") return "image/png";
  if (e === "webp") return "image/webp";
  return null;
}

/** Comprueba que los bytes se corresponden con el tipo declarado (evita enviar basura a la API). */
export function coincideFirma(datos: Uint8Array, tipo: TipoOcr): boolean {
  const empieza = (...b: number[]) => b.every((v, i) => datos[i] === v);
  switch (tipo) {
    case "application/pdf":
      return empieza(0x25, 0x50, 0x44, 0x46); // %PDF
    case "image/jpeg":
      return empieza(0xff, 0xd8, 0xff);
    case "image/png":
      return empieza(0x89, 0x50, 0x4e, 0x47);
    case "image/webp":
      return empieza(0x52, 0x49, 0x46, 0x46) && datos[8] === 0x57 && datos[9] === 0x45 && datos[10] === 0x42 && datos[11] === 0x50; // RIFF....WEBP
  }
}

function aBase64(datos: Uint8Array): string {
  return Buffer.from(datos.buffer, datos.byteOffset, datos.byteLength).toString("base64");
}

export interface OpcionesClaudeOcr {
  clave: string;
  datos: Uint8Array;
  tipo: TipoOcr;
  modelo?: string;
  /** Inyectable para pruebas. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Registro de diagnóstico (por defecto console.error). Nunca recibe la clave. */
  log?: (mensaje: string) => void;
}

export async function extraerConClaude(o: OpcionesClaudeOcr): Promise<ResultadoClaudeOcr> {
  const modelo = o.modelo || MODELO_OCR_POR_DEFECTO;
  const log = o.log ?? ((m: string) => console.error(m));
  const llamar = o.fetchImpl ?? fetch;

  if (!coincideFirma(o.datos, o.tipo)) {
    return { ok: false, status: 415, error: "El contenido del archivo no coincide con su formato" };
  }

  const datos = aBase64(o.datos);
  const bloque =
    o.tipo === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: o.tipo, data: datos } }
      : { type: "image", source: { type: "base64", media_type: o.tipo, data: datos } };

  let respuesta: Response;
  try {
    respuesta = await llamar(URL_MENSAJES, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": o.clave, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: modelo,
        max_tokens: 4096,
        // Sin `effort`: parámetro no verificable aquí; la salida estructurada garantiza el esquema.
        output_config: { format: { type: "json_schema", schema: ESQUEMA_GASTO } },
        messages: [{ role: "user", content: [bloque, { type: "text", text: PROMPT_EXTRACCION }] }],
      }),
      signal: AbortSignal.timeout(o.timeoutMs ?? 55_000),
    });
  } catch (e) {
    log(`[ocr] no se pudo contactar con la API: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, status: 502, error: "No se pudo contactar con el servicio de lectura" };
  }

  let cuerpo: RespuestaMensajes | null = null;
  try {
    cuerpo = (await respuesta.json()) as RespuestaMensajes;
  } catch {
    cuerpo = null;
  }

  if (!respuesta.ok) {
    const detalle = `${cuerpo?.error?.type ?? "error"}: ${cuerpo?.error?.message ?? "sin detalle"}`.slice(0, 300);
    log(`[ocr] la API respondió ${respuesta.status} — ${detalle}`);
    return { ok: false, status: 502, error: "El servicio de lectura rechazó la petición", detalle };
  }
  if (!cuerpo) return { ok: false, status: 502, error: "Respuesta de lectura no válida" };
  if (cuerpo.stop_reason === "refusal") return { ok: false, status: 422, error: "El documento no se pudo procesar" };
  if (cuerpo.stop_reason === "max_tokens") return { ok: false, status: 502, error: "La lectura se cortó antes de terminar" };

  const texto = cuerpo.content?.find((b) => b.type === "text")?.text;
  let bruto: unknown = null;
  try {
    bruto = texto ? JSON.parse(texto) : null;
  } catch {
    bruto = null;
  }
  const salida = validarSalidaClaude(bruto);
  if (!salida) return { ok: false, status: 502, error: "Respuesta de lectura no válida" };

  const estructurado = salidaATicket(salida);
  return { ok: true, modelo, confianza: estructurado.confianza ?? 0, estructurado };
}
