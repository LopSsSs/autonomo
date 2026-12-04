/**
 * Proveedor gratuito de OCR con IA: API de Gemini (Google AI Studio). Misma entrada/salida que claude-ocr.ts, así
 * /api/ocr y scripts/test-ocr.ts eligen proveedor sin cambiar nada más. Solo servidor / scripts: la clave no va al navegador.
 *
 * Capa gratuita: con límites de uso y, según los términos de Google, los datos enviados pueden usarse para mejorar sus
 * productos. Para facturas con datos de clientes (RGPD) conviene la capa de pago (sin ese uso) o la API de Claude.
 */
import { ESQUEMA_GASTO, PROMPT_EXTRACCION, salidaATicket, validarSalidaClaude } from "./estructurado";
import { coincideFirma, type OpcionesClaudeOcr, type ResultadoClaudeOcr } from "./claude-ocr";

/** Orden de preferencia: si el primero no está disponible (cuota, 404, 503) se prueba el siguiente. */
export const MODELOS_GEMINI_POR_DEFECTO = ["gemini-2.5-flash", "gemini-2.5-flash-lite"] as const;
export const URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";

interface RespuestaGemini {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

const REINTENTABLES = new Set([404, 429, 500, 503]);

export async function extraerConGemini(o: OpcionesClaudeOcr): Promise<ResultadoClaudeOcr> {
  const log = o.log ?? ((m: string) => console.error(m));
  const llamar = o.fetchImpl ?? fetch;
  const modelos = o.modelo ? [o.modelo] : [...MODELOS_GEMINI_POR_DEFECTO];

  if (!coincideFirma(o.datos, o.tipo)) {
    return { ok: false, status: 415, error: "El contenido del archivo no coincide con su formato" };
  }
  const datos = Buffer.from(o.datos.buffer, o.datos.byteOffset, o.datos.byteLength).toString("base64");
  const instrucciones =
    `${PROMPT_EXTRACCION}\n\nResponde ÚNICAMENTE con un objeto JSON válido (sin texto adicional ni bloques de código) ` +
    `que cumpla exactamente este esquema JSON:\n${JSON.stringify(ESQUEMA_GASTO)}`;

  let ultimo: ResultadoClaudeOcr = { ok: false, status: 502, error: "No se pudo contactar con el servicio de lectura" };
  for (const modelo of modelos) {
    let respuesta: Response;
    try {
      respuesta = await llamar(`${URL_GEMINI}/${encodeURIComponent(modelo)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": o.clave },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ inline_data: { mime_type: o.tipo, data: datos } }, { text: instrucciones }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0, maxOutputTokens: 4096 },
        }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 55_000),
      });
    } catch (e) {
      log(`[ocr] no se pudo contactar con Gemini (${modelo}): ${e instanceof Error ? e.name : "error"}`);
      ultimo = { ok: false, status: 502, error: "No se pudo contactar con el servicio de lectura" };
      continue;
    }

    let cuerpo: RespuestaGemini | null = null;
    try {
      cuerpo = (await respuesta.json()) as RespuestaGemini;
    } catch {
      cuerpo = null;
    }

    if (!respuesta.ok) {
      const detalle = `${cuerpo?.error?.status ?? "error"}: ${cuerpo?.error?.message ?? "sin detalle"}`.slice(0, 300);
      log(`[ocr] Gemini (${modelo}) respondió ${respuesta.status} — ${detalle}`);
      ultimo =
        respuesta.status === 429
          ? { ok: false, status: 429, error: "Límite gratuito de lecturas alcanzado: inténtalo más tarde", detalle }
          : { ok: false, status: 502, error: "El servicio de lectura rechazó la petición", detalle };
      if (REINTENTABLES.has(respuesta.status)) continue;
      return ultimo;
    }
    if (!cuerpo) return { ok: false, status: 502, error: "Respuesta de lectura no válida" };
    if (cuerpo.promptFeedback?.blockReason) return { ok: false, status: 422, error: "El documento no se pudo procesar" };

    const candidato = cuerpo.candidates?.[0];
    if (candidato?.finishReason === "MAX_TOKENS") return { ok: false, status: 502, error: "La lectura se cortó antes de terminar" };
    if (candidato?.finishReason === "SAFETY" || candidato?.finishReason === "RECITATION") {
      return { ok: false, status: 422, error: "El documento no se pudo procesar" };
    }

    const texto = candidato?.content?.parts?.map((p) => p.text ?? "").join("").trim();
    let bruto: unknown = null;
    try {
      bruto = texto ? JSON.parse(texto.replace(/^```(?:json)?\s*|\s*```$/g, "")) : null;
    } catch {
      bruto = null;
    }
    const salida = validarSalidaClaude(bruto);
    if (!salida) return { ok: false, status: 502, error: "Respuesta de lectura no válida" };

    const estructurado = salidaATicket(salida);
    return { ok: true, modelo, confianza: estructurado.confianza ?? 0, estructurado };
  }
  return ultimo;
}
