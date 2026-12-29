import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { _reiniciarDemo, crearClienteDemo } from "@/lib/demo/cliente-demo";
import { EMPRESA_ID } from "@/lib/demo/datos";
import { PASOS_ESTANDAR } from "@/lib/piscinas/checklist";
import {
  anadirPaso, borrarObra, filtrarObras, guardarEstimacion, guardarObra, listarObras, listarPasos, marcarPaso, obtenerObra,
} from "@/lib/piscinas/servicio";

const sb = () => crearClienteDemo() as unknown as SupabaseClient;
const form = {
  nombre: "Chalet Prueba", direccion: "Calle Álamo 3", fecha: "2026-05-10", forma: "rectangular", tipo_vaso: "",
  largo: "8", ancho: "4", profundidad: "1,5", estado: "pendiente", caudal_m3h: "12", sal_objetivo_gl: "4", notas: "",
};

beforeEach(() => _reiniciarDemo());

describe("obras", () => {
  it("crea la obra con volumen calculado y checklist estándar", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    expect(o.volumen_m3).toBe(48);
    expect(o.notas).toBeNull();
    const pasos = await listarPasos(sb(), o.id);
    expect(pasos.map((p) => p.clave)).toEqual(PASOS_ESTANDAR.map((p) => p.clave));
    expect(pasos.every((p) => p.completado_at === null)).toBe(true);
  });

  it("edita y recalcula el volumen", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    const n = await guardarObra(sb(), EMPRESA_ID, { ...form, largo: "10", estado: "en_curso" }, o);
    expect(n.volumen_m3).toBe(60);
    expect(n.estado).toBe("en_curso");
    expect((await listarPasos(sb(), o.id)).length).toBe(PASOS_ESTANDAR.length);
  });

  it("valida con mensajes claros", async () => {
    await expect(guardarObra(sb(), EMPRESA_ID, { ...form, nombre: "  " })).rejects.toThrow("Pon el nombre del cliente o de la obra");
    await expect(guardarObra(sb(), EMPRESA_ID, { ...form, largo: "ocho" })).rejects.toThrow("Largo: escribe un número válido");
    await expect(guardarObra(sb(), EMPRESA_ID, { ...form, profundidad: "30" })).rejects.toThrow("Profundidad media: el máximo es 10");
  });

  it("busca sin tildes y filtra por estado", async () => {
    await guardarObra(sb(), EMPRESA_ID, form);
    const todas = await listarObras(sb(), EMPRESA_ID);
    expect(filtrarObras(todas, "alamo", null).map((o) => o.nombre)).toContain("Chalet Prueba");
    expect(filtrarObras(todas, "alamo", "terminada")).toEqual([]);
  });

  it("la estimación por foto se conserva hasta que se corrigen las medidas", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    await guardarEstimacion(sb(), o, { forma: "rectangular", largo: 7, ancho: 3, profundidad: 1.4, volumenMin: 26, volumenMax: 33, conReferencia: true, observaciones: "" });
    const foto = (await obtenerObra(sb(), EMPRESA_ID, o.id))!;
    expect(foto.volumen_origen).toBe("foto");
    expect(foto.volumen_m3).toBe(29.4);
    const igual = await guardarObra(sb(), EMPRESA_ID, { ...form, largo: "7", ancho: "3", profundidad: "1,4" }, foto);
    expect(igual.volumen_origen).toBe("foto");
    const corregida = await guardarObra(sb(), EMPRESA_ID, { ...form, largo: "7,2", ancho: "3", profundidad: "1,4" }, igual);
    expect(corregida.volumen_origen).toBe("medidas");
  });

  it("borra la obra", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    await borrarObra(sb(), o);
    expect(await obtenerObra(sb(), EMPRESA_ID, o.id)).toBeNull();
  });
});

describe("checklist", () => {
  it("guarda fecha y hora al marcar y la quita al desmarcar", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    const paso = (await listarPasos(sb(), o.id))[0]!;
    await marcarPaso(sb(), paso, true, {}, new Date("2026-05-11T10:30:00Z"));
    let p = (await listarPasos(sb(), o.id))[0]!;
    expect(p.completado_at).toBe("2026-05-11T10:30:00.000Z");
    await marcarPaso(sb(), p, false);
    p = (await listarPasos(sb(), o.id))[0]!;
    expect(p.completado_at).toBeNull();
  });

  it("la prueba de presión exige presión y resultado", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    const prueba = (await listarPasos(sb(), o.id)).find((p) => p.clave === "prueba_presion")!;
    await expect(marcarPaso(sb(), prueba, true, {})).rejects.toThrow("Anota la presión");
    await marcarPaso(sb(), prueba, true, { presion_bar: "3,5", resultado: "correcta" });
    const p = (await listarPasos(sb(), o.id)).find((x) => x.clave === "prueba_presion")!;
    expect(p.datos).toEqual({ presion_bar: 3.5, resultado: "correcta" });
  });

  it("permite pasos personalizados", async () => {
    const o = await guardarObra(sb(), EMPRESA_ID, form);
    await anadirPaso(sb(), EMPRESA_ID, o.id, "Montar cascada", 99);
    expect((await listarPasos(sb(), o.id)).at(-1)?.titulo).toBe("Montar cascada");
    await expect(anadirPaso(sb(), EMPRESA_ID, o.id, " ", 100)).rejects.toThrow("Escribe el nombre");
  });
});
