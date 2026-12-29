import { describe, expect, it } from "vitest";
import { horasFiltracion, salKg, textoHoras, textoVolumen, volumenM3 } from "@/lib/piscinas/calculos";

describe("volumen", () => {
  it("rectangular", () => expect(volumenM3("rectangular", 8, 4, 1.5)).toBe(48));
  it("ovalada usa π/4", () => expect(volumenM3("ovalada", 8, 4, 1.5)).toBe(37.7));
  it("riñón y forma libre son menores que el rectángulo", () => {
    expect(volumenM3("rinon", 8, 4, 1.5)).toBe(36);
    expect(volumenM3("libre", 8, 4, 1.5)).toBe(38.4);
  });
  it("sin medidas o con valores no válidos devuelve null", () => {
    expect(volumenM3("rectangular", null, 4, 1.5)).toBeNull();
    expect(volumenM3("rectangular", 8, 0, 1.5)).toBeNull();
    expect(volumenM3("rectangular", 8, 4, -1)).toBeNull();
    expect(volumenM3("rectangular", Number.NaN, 4, 1)).toBeNull();
  });
});

describe("sal", () => {
  it("4 g/L por defecto: 48 m³ = 192 kg", () => expect(salKg(48)).toBe(192));
  it("concentración configurable", () => expect(salKg(48, 5)).toBe(240));
  it("descuenta la sal que ya tiene el agua", () => expect(salKg(48, 4, 3)).toBe(48));
  it("si ya sobra sal no pide añadir", () => expect(salKg(48, 4, 5)).toBe(0));
  it("sin volumen devuelve null", () => expect(salKg(null)).toBeNull());
});

describe("filtración", () => {
  it("volumen / caudal por renovaciones", () => expect(horasFiltracion(48, 12, 2)).toEqual({ unaRenovacion: 4, recomendadas: 8, insuficiente: false }));
  it("por defecto 1,5 renovaciones", () => expect(horasFiltracion(48, 12)?.recomendadas).toBe(6));
  it("limita a 24 h y avisa", () => expect(horasFiltracion(200, 5)).toEqual({ unaRenovacion: 40, recomendadas: 24, insuficiente: true }));
  it("sin caudal devuelve null", () => expect(horasFiltracion(48, null)).toBeNull());
});

describe("textos", () => {
  it("horas y minutos", () => {
    expect(textoHoras(6.25)).toBe("6 h 15 min");
    expect(textoHoras(8)).toBe("8 h");
  });
  it("el volumen por foto siempre es un rango", () => {
    expect(textoVolumen({ volumen_m3: 45, volumen_origen: "foto", estimacion: { volumenMin: 42, volumenMax: 48 } })).toBe("42–48 m³ (estimado por foto)");
    expect(textoVolumen({ volumen_m3: 45, volumen_origen: "medidas", estimacion: null })).toBe("45 m³");
  });
});
