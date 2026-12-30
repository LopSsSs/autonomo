/** Llamada a Gemini para «Piscinas». SOLO servidor: usa PISCINAS_GEMINI_API_KEY (o GEMINI_API_KEY). */
const URL_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const MODELOS = ["gemini-2.5-flash", "gemini-3.5-flash-lite"] as const;

export type Parte = { text: string } | { inline_data: { mime_type: string; data: string } };
export type Turno = { role: "user" | "model"; parts: Parte[] };
export type RespuestaIA = { ok: true; texto: string } | { ok: false; status: number; error: string };

export async function preguntarGemini(o: {
  clave: string; sistema: string; turnos: Turno[]; json?: boolean; modelo?: string; fetchImpl?: typeof fetch; timeoutMs?: number;
}): Promise<RespuestaIA> {
  const llamar = o.fetchImpl ?? fetch;
  const modelos = o.modelo ? [o.modelo, ...MODELOS] : [...MODELOS];
  const limite = Date.now() + (o.timeoutMs ?? 50_000);
  const maxPorIntento = Math.min(o.timeoutMs ?? 50_000, 20_000);
  let ultimo: RespuestaIA = { ok: false, status: 502, error: "No se pudo contactar con la IA. Inténtalo otra vez." };

  for (const modelo of modelos) {
    const queda = limite - Date.now();
    if (queda <= 1000) break;
    try {
      const res = await llamar(`${URL_BASE}/${encodeURIComponent(modelo)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": o.clave },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: o.sistema }] },
          contents: o.turnos,
          generationConfig: { maxOutputTokens: 8192, ...(o.json ? { responseMimeType: "application/json" } : {}) },
        }),
        signal: AbortSignal.timeout(Math.min(queda, maxPorIntento)),
      });
      if (!res.ok) {
        console.error(`[piscinas] Gemini (${modelo}) respondió ${res.status}`);
        ultimo = res.status === 429
          ? { ok: false, status: 429, error: "Has llegado al límite de uso de Gemini. Espera un poco." }
          : { ok: false, status: 502, error: "La IA rechazó la petición. Revisa la clave de Gemini si se repite." };
        if ([404, 429, 500, 503].includes(res.status)) continue;
        return ultimo;
      }
      const cuerpo = (await res.json()) as { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[] };
      const candidato = cuerpo.candidates?.[0];
      const texto = candidato?.content?.parts?.map((p) => p.text ?? "").join("").trim();
      if (candidato?.finishReason === "MAX_TOKENS") return { ok: false, status: 502, error: "La respuesta se cortó. Haz una pregunta más concreta." };
      if (!texto) return { ok: false, status: 422, error: "La IA no pudo responder a esto." };
      return { ok: true, texto };
    } catch (e) {
      console.error(`[piscinas] sin respuesta de Gemini (${modelo}): ${e instanceof Error ? e.name : "error"}`);
    }
  }
  return ultimo;
}
