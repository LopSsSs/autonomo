import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { _reiniciarDemo, crearClienteDemo } from "@/lib/demo/cliente-demo";
import { EMPRESA_ID } from "@/lib/demo/datos";
import { fotoPermitida, responder, type Pregunta } from "@/lib/piscinas/asistente";
import { interpretarEstimacion, rangoCorregido } from "@/lib/piscinas/estimacion";
import { MODELOS, preguntarGemini } from "@/lib/piscinas/gemini";
import { AVISO_CUADROS } from "@/lib/piscinas/prompts";
import { resumenParte } from "@/lib/piscinas/resumen";

const OBRA = "00000000-0000-4000-8000-0000000f0001";
const m = (n: number) => ({ estimado: n, min: n, max: n });
const foto = { es_piscina: true, forma: "rectangular", referencia_usada: true, largo: m(8), ancho: m(4), profundidad: m(1.5), observaciones: "" };

describe("estimación por foto", () => {
  it("siempre da un rango, aunque el modelo dé cifras exactas", () => {
    const e = interpretarEstimacion(foto, true).estimacion!;
    expect([e.volumenMin, e.volumenMax]).toEqual([43.2, 52.8]);
    expect(e.conReferencia).toBe(true);
  });
  it("sin referencia el rango es mucho más ancho", () => {
    const e = interpretarEstimacion(foto, false).estimacion!;
    expect([e.volumenMin, e.volumenMax]).toEqual([31.2, 64.8]);
    expect(e.conReferencia).toBe(false);
  });
  it("rechaza fotos sin piscina o respuestas rotas", () => {
    expect(interpretarEstimacion({ ...foto, es_piscina: false }, true).error).toContain("No se ve bien");
    expect(interpretarEstimacion(null, true).error).toBeDefined();
  });
  it("recalcula el rango al corregir las medidas", () => {
    const e = interpretarEstimacion(foto, true).estimacion!;
    expect(rangoCorregido(e, { forma: "rectangular", largo: 10, ancho: 4, profundidad: 1.5 }).volumenMax).toBe(66);
  });
});

const respuesta = (status: number, texto = "") =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: texto }] } }] }), { status });

describe("cliente de Gemini", () => {
  it("manda la clave en cabecera y pasa al modelo de reserva si falla el primero", async () => {
    const f = vi.fn().mockResolvedValueOnce(respuesta(503)).mockResolvedValueOnce(respuesta(200, "hola"));
    const r = await preguntarGemini({ clave: "k", sistema: "s", turnos: [], fetchImpl: f });
    expect(r).toEqual({ ok: true, texto: "hola" });
    expect(f.mock.calls[0]![0]).not.toContain("key=");
    expect(f.mock.calls[0]![1].headers["x-goog-api-key"]).toBe("k");
    expect(f.mock.calls[1]![0]).toContain(MODELOS[1]);
  });

  it("pasa al modelo de reserva si el primero agota el tiempo o lanza error", async () => {
    const f = vi.fn().mockRejectedValueOnce(new DOMException("timeout", "TimeoutError")).mockResolvedValueOnce(respuesta(200, "respaldo"));
    const r = await preguntarGemini({ clave: "k", sistema: "s", turnos: [], fetchImpl: f, timeoutMs: 10_000 });
    expect(r).toEqual({ ok: true, texto: "respaldo" });
    expect(f.mock.calls[0]![0]).toContain(MODELOS[0]);
    expect(f.mock.calls[1]![0]).toContain(MODELOS[1]);
  });
});

describe("asistente", () => {
  const sb = () => crearClienteDemo() as unknown as SupabaseClient;
  const base: Pregunta = { empresaId: EMPRESA_ID, obraId: null, ambito: "general", pregunta: "¿Cuánta sal?", fotoRuta: null };
  const mensajes = async () => (await sb().from("piscina_mensajes").select("*")).data as { obra_id: string | null; ambito: string; rol: string }[];
  beforeEach(() => _reiniciarDemo());

  it("usa los datos de la obra abierta y guarda el historial por obra", async () => {
    const ia = vi.fn().mockResolvedValue({ ok: true, texto: "192 kg" });
    await responder(sb(), { ...base, obraId: OBRA }, "k", ia);
    expect(ia.mock.calls[0]![0].sistema).toContain("Volumen: 48 m³");
    expect(ia.mock.calls[0]![0].sistema).toContain("Marca Demo B-75");
    expect((await mensajes()).map((x) => [x.obra_id, x.rol])).toEqual([[OBRA, "usuario"], [OBRA, "asistente"]]);
  });

  it("cuadros va aparte y siempre lleva el aviso de seguridad", async () => {
    const ia = vi.fn().mockResolvedValue({ ok: true, texto: "Respuesta" });
    await responder(sb(), base, "k", ia);
    const r = await responder(sb(), { ...base, ambito: "cuadros" }, "k", ia);
    expect(r.ok && r.texto.startsWith(AVISO_CUADROS)).toBe(true);
    expect(ia.mock.calls[1]![0].turnos).toHaveLength(1);
    expect((await mensajes()).filter((x) => x.ambito === "cuadros")).toHaveLength(2);
  });

  it("si la IA falla no guarda nada", async () => {
    await responder(sb(), base, "k", vi.fn().mockResolvedValue({ ok: false, status: 502, error: "x" }));
    expect(await mensajes()).toEqual([]);
  });

  it("admite fotos de la propia empresa en general y cuadros, y rechaza rutas ajenas", () => {
    const ruta = `${EMPRESA_ID}/chat/00000000-0000-4000-8000-000000000001.jpg`;
    expect(fotoPermitida({ empresaId: EMPRESA_ID, ambito: "cuadros", fotoRuta: ruta })).toBe(true);
    expect(fotoPermitida({ empresaId: EMPRESA_ID, ambito: "general", fotoRuta: ruta })).toBe(true);
    expect(fotoPermitida({ empresaId: EMPRESA_ID, ambito: "cuadros", fotoRuta: `otra/chat/x.jpg` })).toBe(false);
    expect(fotoPermitida({ empresaId: EMPRESA_ID, ambito: "general", fotoRuta: `${EMPRESA_ID}/otra/00000000-0000-4000-8000-000000000001.jpg` })).toBe(false);
  });
});

describe("resumen para WhatsApp", () => {
  it("incluye solo lo anotado", () => {
    const t = resumenParte({ nombre: "Villa", direccion: null }, { id: "1", obra_id: "o", fecha: "2026-05-04", horas: 6, trabajo: "Tubería", materiales: null, incidencias: null });
    expect(t).toContain("Fecha: 04-05-2026 · 6 h");
    expect(t).toContain("Tubería");
    expect(t).not.toContain("Materiales");
  });
});
