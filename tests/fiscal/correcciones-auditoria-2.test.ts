import { describe, expect, it } from "vitest";
import { estadoUmbral347, gastoDeducibleIRPF, modelo303, modelo347 } from "@/lib/fiscal";
import { gasto } from "./helpers";

describe("gasto deducible en IRPF", () => {
  it("con IRPF menor que IVA no recorta la base", () => {
    expect(gastoDeducibleIRPF(gasto("2026-03-01", 100, 21, { deducible_pct: 100, deducible_irpf_pct: 15 }))).toBe(15);
  });
  it("dieta en efectivo: ni IRPF ni IVA", () => {
    const g = gasto("2026-03-01", 20, 10, { categoria: "dietas", metodo_pago: "efectivo" });
    expect(gastoDeducibleIRPF(g)).toBe(0);
    expect(modelo303([], [g], 0, { anio: 2026, trimestre: 1 }).soportado.cuota).toBe(0);
  });
  it("kilometraje por tarifa no deduce salvo % de IRPF informado", () => {
    expect(gastoDeducibleIRPF(gasto("2026-03-01", 50, 0, { categoria: "kilometraje" }))).toBe(0);
    expect(gastoDeducibleIRPF(gasto("2026-03-01", 50, 0, { categoria: "kilometraje", deducible_irpf_pct: 100 }))).toBe(50);
  });
});

describe("303 · saldo arrastrado en el 4T", () => {
  const p = { anio: 2026, trimestre: 4 as const };
  it("por defecto se sigue compensando", () => {
    expect(modelo303([], [], 100, p)).toMatchObject({ tipoResultado: "cero", cuotasPendientes: 100 });
  });
  it("si se pide devolución, se devuelve", () => {
    expect(modelo303([], [], 100, p, { saldo4T: "devolver" })).toMatchObject({ tipoResultado: "a_devolver", resultado: -100, cuotasPendientes: 0 });
  });
});

describe("347", () => {
  it("excluye cuotas de autónomo, tasas y gastos no afectos", () => {
    const base = { proveedor_nif: "B12345674", proveedor_nombre: "X" };
    const gastos = [
      gasto("2026-03-01", 4000, 0, { ...base, categoria: "cuota_autonomo" }),
      gasto("2026-03-01", 4000, 0, { ...base, categoria: "impuestos_tasas" }),
      gasto("2026-03-01", 4000, 21, { ...base, afecto_actividad: false }),
    ];
    expect(modelo347([], gastos, 2026).declarables).toEqual([]);
  });
  it("un neto negativo que supera el umbral se declara", () => {
    expect(estadoUmbral347(-4000)).toBe("supera");
  });
});
