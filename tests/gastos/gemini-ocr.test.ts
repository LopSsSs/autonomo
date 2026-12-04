import { describe, expect, it, vi } from "vitest";
import { extraerConGemini, MODELOS_GEMINI_POR_DEFECTO, URL_GEMINI } from "@/lib/scanner/gemini-ocr";
import { elegirProveedorOcr } from "@/lib/scanner/proveedor-ocr";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const SALIDA_OK = {
  proveedor: "Ferretería Sol, S.L.",
  nif_proveedor: "B12345674",
  nif_receptor: null,
  fecha: "2026-11-30",
  numero_factura: "A-2026/118",
  desglose_iva: [{ iva_pct: 21, base: 100, cuota: 21 }],
  retencion_irpf: null,
  retencion_pct: null,
  total: 121,
  categoria: "material_oficina",
  metodo_pago: "tarjeta",
  es_factura_completa: false,
  confianza: 0.9,
  avisos: [],
};

const ok = (texto: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: texto }] }, ...extra }] }), { status: 200 });
const err = (status: number, msg = "x") => new Response(JSON.stringify({ error: { code: status, status: "ERR", message: msg } }), { status });

function fetchSeq(...rs: (Response | Error)[]) {
  let i = 0;
  return vi.fn(async (_u: unknown, _init?: RequestInit) => {
    const r = rs[Math.min(i++, rs.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as unknown as typeof fetch & { mock: { calls: [string, RequestInit][] } };
}
const base = { clave: "AIza-test", log: () => undefined };

describe("extraerConGemini", () => {
  it("PDF → petición correcta (endpoint, cabecera, inline_data, JSON) y resultado validado", async () => {
    const f = fetchSeq(ok(JSON.stringify(SALIDA_OK)));
    const r = await extraerConGemini({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: f });
    expect(r.ok).toBe(true);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`${URL_GEMINI}/${MODELOS_GEMINI_POR_DEFECTO[0]}:generateContent`);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIza-test");
    expect(String(url)).not.toContain("AIza-test"); // la clave nunca va en la URL
    const cuerpo = JSON.parse(String(init.body));
    expect(cuerpo.generationConfig.responseMimeType).toBe("application/json");
    expect(cuerpo.contents[0].parts[0].inline_data).toEqual({ mime_type: "application/pdf", data: Buffer.from(PDF).toString("base64") });
    if (r.ok) expect(r.estructurado).toMatchObject({ proveedor: "Ferretería Sol, S.L.", total: 121, tipo_iva: 21 });
  });

  it("acepta JSON envuelto en un bloque ```json", async () => {
    const r = await extraerConGemini({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSeq(ok("```json\n" + JSON.stringify(SALIDA_OK) + "\n```")) });
    expect(r.ok).toBe(true);
  });

  it("cuota agotada (429) en el primer modelo → prueba el segundo", async () => {
    const f = fetchSeq(err(429), ok(JSON.stringify(SALIDA_OK)));
    const r = await extraerConGemini({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: f });
    expect(r.ok && r.modelo).toBe(MODELOS_GEMINI_POR_DEFECTO[1]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("429 en todos los modelos → status 429 con mensaje claro", async () => {
    const r = await extraerConGemini({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSeq(err(429)) });
    expect(r).toMatchObject({ ok: false, status: 429 });
  });

  it("error 400 no se reintenta y no filtra la clave en el registro", async () => {
    const log = vi.fn();
    const f = fetchSeq(err(400, "bad"));
    const r = await extraerConGemini({ ...base, log, datos: PDF, tipo: "application/pdf", fetchImpl: f });
    expect(r).toMatchObject({ ok: false, status: 502 });
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).not.toContain("AIza-test");
  });

  it("modelo indicado: solo se usa ese", async () => {
    const f = fetchSeq(err(429));
    await extraerConGemini({ ...base, modelo: "gemini-x", datos: PDF, tipo: "application/pdf", fetchImpl: f });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![0]).toContain("gemini-x");
  });

  it("bytes que no coinciden con el tipo → 415 sin llamar a la API", async () => {
    const f = fetchSeq(ok("{}"));
    const r = await extraerConGemini({ ...base, datos: PNG, tipo: "application/pdf", fetchImpl: f });
    expect(r).toMatchObject({ ok: false, status: 415 });
    expect(f).not.toHaveBeenCalled();
  });

  it.each([
    ["bloqueo del prompt", new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 }), 422],
    ["finishReason SAFETY", ok("", { finishReason: "SAFETY" }), 422],
    ["salida truncada", ok('{"prov', { finishReason: "MAX_TOKENS" }), 502],
    ["no es JSON", ok("hola"), 502],
    ["no cumple el esquema", ok(JSON.stringify({ ...SALIDA_OK, total: "121" })), 502],
    ["respuesta vacía", new Response("{}", { status: 200 }), 502],
  ])("%s", async (_n, resp, status) => {
    const r = await extraerConGemini({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSeq(resp as Response) });
    expect(r).toMatchObject({ ok: false, status });
  });

  it("error de red → 502", async () => {
    const r = await extraerConGemini({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSeq(new Error("boom")) });
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});

describe("elegirProveedorOcr", () => {
  it("sin claves → null (la app usa Tesseract)", () => expect(elegirProveedorOcr({})).toBeNull());
  it("solo Gemini → gemini", () => expect(elegirProveedorOcr({ GEMINI_API_KEY: "g" })?.nombre).toBe("gemini"));
  it("solo Claude → claude", () => expect(elegirProveedorOcr({ ANTHROPIC_API_KEY: "a" })?.nombre).toBe("claude"));
  it("ambas → claude por defecto, y OCR_PROVIDER fuerza el otro", () => {
    const env = { ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" };
    expect(elegirProveedorOcr(env)?.nombre).toBe("claude");
    expect(elegirProveedorOcr({ ...env, OCR_PROVIDER: "gemini" })?.nombre).toBe("gemini");
  });
  it("proveedor forzado sin su clave → null", () => expect(elegirProveedorOcr({ ANTHROPIC_API_KEY: "a", OCR_PROVIDER: "gemini" })).toBeNull());
  it("lee el modelo de su variable", () => expect(elegirProveedorOcr({ GEMINI_API_KEY: "g", GEMINI_OCR_MODEL: "m1" })?.modelo).toBe("m1"));
});
