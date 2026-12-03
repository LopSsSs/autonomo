import { describe, expect, it, vi } from "vitest";
import { coincideFirma, esTipoOcr, extraerConClaude, tipoPorExtension, URL_MENSAJES } from "@/lib/scanner/claude-ocr";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]); // %PDF-1.4
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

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
  confianza: 0.93,
  avisos: [],
};

const respuestaApi = (texto: string, extra: Record<string, unknown> = {}, status = 200) =>
  new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: texto }], ...extra }), { status });

function fetchSimulado(r: Response | Error) {
  return vi.fn(async (_url: unknown, _init?: RequestInit) => {
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch & { mock: { calls: [string, RequestInit][] } };
}

const base = { clave: "sk-ant-test", log: () => undefined };

describe("firmas de archivo", () => {
  it("reconoce PDF, JPEG, PNG y WebP y rechaza el resto", () => {
    expect(coincideFirma(PDF, "application/pdf")).toBe(true);
    expect(coincideFirma(JPG, "image/jpeg")).toBe(true);
    expect(coincideFirma(PNG, "image/png")).toBe(true);
    expect(coincideFirma(WEBP, "image/webp")).toBe(true);
    expect(coincideFirma(PNG, "application/pdf")).toBe(false);
    expect(coincideFirma(new Uint8Array([1, 2, 3]), "image/jpeg")).toBe(false);
    expect(coincideFirma(new Uint8Array(), "image/png")).toBe(false);
  });
  it("tipos admitidos y extensiones", () => {
    expect(esTipoOcr("application/pdf")).toBe(true);
    expect(esTipoOcr("image/gif")).toBe(false);
    expect(tipoPorExtension("C:\\facturas\\a.PDF")).toBe("application/pdf");
    expect(tipoPorExtension("b.jpeg")).toBe("image/jpeg");
    expect(tipoPorExtension("c.png")).toBe("image/png");
    expect(tipoPorExtension("d.txt")).toBeNull();
  });
});

describe("extraerConClaude · petición", () => {
  it("PDF → bloque `document` con base64, esquema JSON y cabeceras correctas", async () => {
    const f = fetchSimulado(respuestaApi(JSON.stringify(SALIDA_OK)));
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: f });
    expect(r.ok).toBe(true);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(URL_MENSAJES);
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-test");
    expect((init.headers as Record<string, string>)["anthropic-version"]).toBe("2023-06-01");
    const cuerpo = JSON.parse(String(init.body));
    expect(cuerpo.model).toBe("claude-sonnet-5-5");
    expect(cuerpo.output_config.format.type).toBe("json_schema");
    expect(cuerpo.output_config.effort).toBeUndefined();
    const [bloque, texto] = cuerpo.messages[0].content;
    expect(bloque).toEqual({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(PDF).toString("base64") } });
    expect(texto.type).toBe("text");
  });

  it.each([
    ["image/jpeg", JPG],
    ["image/png", PNG],
    ["image/webp", WEBP],
  ] as const)("%s → bloque `image`", async (tipo, datos) => {
    const f = fetchSimulado(respuestaApi(JSON.stringify(SALIDA_OK)));
    const r = await extraerConClaude({ ...base, datos, tipo, fetchImpl: f });
    expect(r.ok).toBe(true);
    const bloque = JSON.parse(String(f.mock.calls[0]![1].body)).messages[0].content[0];
    expect(bloque.type).toBe("image");
    expect(bloque.source.media_type).toBe(tipo);
  });

  it("usa el modelo indicado", async () => {
    const f = fetchSimulado(respuestaApi(JSON.stringify(SALIDA_OK)));
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", modelo: "claude-opus-5-5", fetchImpl: f });
    expect(JSON.parse(String(f.mock.calls[0]![1].body)).model).toBe("claude-opus-5-5");
    expect(r.ok && r.modelo).toBe("claude-opus-5-5");
  });

  it("no llama a la API si los bytes no coinciden con el tipo declarado", async () => {
    const f = fetchSimulado(respuestaApi("{}"));
    const r = await extraerConClaude({ ...base, datos: PNG, tipo: "application/pdf", fetchImpl: f });
    expect(r).toMatchObject({ ok: false, status: 415 });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("extraerConClaude · resultado", () => {
  it("convierte la salida a EstructuradoTicket (desglose, NIF, total)", async () => {
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(respuestaApi(JSON.stringify(SALIDA_OK))) });
    if (!r.ok) throw new Error("debería ser ok");
    expect(r.confianza).toBeCloseTo(0.93);
    expect(r.estructurado).toMatchObject({
      proveedor: "Ferretería Sol, S.L.", fecha: "2026-11-30", total: 121, base_imponible: 100, cuota_iva: 21, tipo_iva: 21,
      numero_factura: "A-2026/118", es_factura_completa: false, categoria: "material_oficina",
    });
  });

  it("descarta tipos de IVA no válidos y fechas con formato incorrecto", async () => {
    const s = { ...SALIDA_OK, fecha: "30/11/2026", desglose_iva: [{ iva_pct: 7, base: 10, cuota: 0.7 }, { iva_pct: 10, base: 50, cuota: 5 }] };
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(respuestaApi(JSON.stringify(s))) });
    if (!r.ok) throw new Error("debería ser ok");
    expect(r.estructurado.fecha).toBeNull();
    expect(r.estructurado.desglose_iva).toEqual([{ iva_pct: 10, base: 50, cuota: 5 }]);
  });

  it("error de la API (400): devuelve 502, registra el motivo y no filtra la clave", async () => {
    const log = vi.fn();
    const f = fetchSimulado(new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "modelo no admitido" } }), { status: 400 }));
    const r = await extraerConClaude({ ...base, log, datos: PDF, tipo: "application/pdf", fetchImpl: f });
    expect(r).toMatchObject({ ok: false, status: 502 });
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]![0])).toContain("400");
    expect(String(log.mock.calls[0]![0])).not.toContain("sk-ant-test");
  });

  it("error de red o timeout → 502", async () => {
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(new Error("boom")) });
    expect(r).toMatchObject({ ok: false, status: 502 });
  });

  it("la API devuelve algo que no es JSON → 502", async () => {
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(new Response("<html>", { status: 200 })) });
    expect(r).toMatchObject({ ok: false, status: 502 });
  });

  it("rechazo del modelo (refusal) → 422", async () => {
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(respuestaApi("", { stop_reason: "refusal" })) });
    expect(r).toMatchObject({ ok: false, status: 422 });
  });

  it("salida truncada (max_tokens) → 502", async () => {
    const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(respuestaApi('{"proveedor":"Fe', { stop_reason: "max_tokens" })) });
    expect(r).toMatchObject({ ok: false, status: 502 });
  });

  it.each([["no es json"], ["{}"], [JSON.stringify({ ...SALIDA_OK, total: "121" })], [JSON.stringify({ ...SALIDA_OK, categoria: "inventada" })]])(
    "salida que no cumple el esquema (%s) → 502",
    async (texto) => {
      const r = await extraerConClaude({ ...base, datos: PDF, tipo: "application/pdf", fetchImpl: fetchSimulado(respuestaApi(texto)) });
      expect(r).toMatchObject({ ok: false, status: 502 });
    },
  );
});
