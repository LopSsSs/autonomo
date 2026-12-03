import { describe, expect, it } from "vitest";
import { modelo111, modelo115 } from "@/lib/fiscal";
import { gasto } from "./helpers";

const prof = (fecha: string, base: number, nif: string | null, ret: number) =>
  gasto(fecha, base, 21, { tipo_retencion: "profesional", proveedor_nif: nif, retencion_irpf: ret });

describe("modelo 111", () => {
  it("agrupa profesionales y trabajo y cuenta perceptores únicos por NIF", () => {
    const m = modelo111([
      prof("2026-01-10", 1000, "12345678Z", 150),
      prof("2026-02-10", 500, "12345678-z", 75), // mismo NIF con otro formato
      prof("2026-03-10", 800, "87654321X", 120),
      gasto("2026-03-15", 2000, 0, { tipo_retencion: "trabajo", proveedor_nif: "11111111H", retencion_irpf: 200 }),
      gasto("2026-03-16", 999, 21), // sin retención: no cuenta
    ]);
    expect(m.profesionales).toEqual({ perceptores: 2, percepciones: 2300, retenciones: 345 });
    expect(m.trabajo).toEqual({ perceptores: 1, percepciones: 2000, retenciones: 200 });
    expect(m.totalRetenciones).toBe(545);
    expect(m.aIngresar).toBe(545);
  });

  it("filtra por trimestre", () => {
    const gs = [prof("2026-01-10", 1000, "12345678Z", 150), prof("2026-05-10", 400, "12345678Z", 60)];
    const m = modelo111(gs, { anio: 2026, trimestre: 2 });
    expect(m.profesionales.retenciones).toBe(60);
    expect(m.periodo).toEqual({ anio: 2026, trimestre: 2 });
  });

  it("sin NIF cada gasto cuenta como un perceptor distinto", () => {
    const m = modelo111([prof("2026-01-10", 100, null, 15), prof("2026-01-11", 100, null, 15)]);
    expect(m.profesionales.perceptores).toBe(2);
  });

  it("sin datos devuelve ceros", () => {
    const m = modelo111([]);
    expect(m.aIngresar).toBe(0);
    expect(m.profesionales.perceptores).toBe(0);
  });

  it("evita errores de coma flotante al acumular retenciones", () => {
    const m = modelo111([prof("2026-01-10", 0.1, "A1", 0.1), prof("2026-01-11", 0.2, "A2", 0.2)]);
    expect(m.profesionales.retenciones).toBe(0.3);
  });
});

describe("modelo 115", () => {
  const alquiler = (fecha: string, base: number, ret: number, nif = "B11111111") =>
    gasto(fecha, base, 21, { tipo_retencion: "alquiler", proveedor_nif: nif, retencion_irpf: ret });

  it("suma base y retención (19 %) de los alquileres", () => {
    const m = modelo115([
      alquiler("2026-01-05", 1000, 190),
      alquiler("2026-02-05", 1000, 190),
      alquiler("2026-03-05", 1000, 190),
      prof("2026-03-10", 500, "12345678Z", 75), // no es alquiler
    ]);
    expect(m.arrendadores).toBe(1);
    expect(m.baseRetenciones).toBe(3000);
    expect(m.retenciones).toBe(570);
    expect(m.aIngresar).toBe(570);
  });

  it("filtra por trimestre y cuenta arrendadores distintos", () => {
    const m = modelo115(
      [alquiler("2026-01-05", 1000, 190, "B1"), alquiler("2026-04-05", 600, 114, "B2"), alquiler("2026-05-05", 400, 76, "B3")],
      { anio: 2026, trimestre: 2 },
    );
    expect(m.arrendadores).toBe(2);
    expect(m.aIngresar).toBe(190);
  });
});
