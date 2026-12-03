import { describe, expect, it } from "vitest";
import {
  amortizacionAcumulada,
  amortizacionEjercicio,
  cuotaAmortizacion,
  cuotaAnualCompleta,
  esBienDeInversion,
  tablaAmortizacion,
  tipoAnualAmortizacion,
  type BienInversion,
} from "@/lib/fiscal";

const bien = (extra: Partial<BienInversion> = {}): BienInversion => ({
  id: "b1",
  descripcion: "Portátil",
  fechaAdquisicion: "2026-04-15",
  valorAdquisicion: 6000,
  valorResidual: 0,
  vidaUtilAnios: 5,
  ...extra,
});

describe("bien de inversión", () => {
  it("supera 3.005,06 € o vida útil > 1 año", () => {
    expect(esBienDeInversion(3005.06, 1)).toBe(false);
    expect(esBienDeInversion(3005.07, 1)).toBe(true);
    expect(esBienDeInversion(100, 2)).toBe(true);
  });
});

describe("amortización lineal con prorrata", () => {
  it("cuota anual completa = (valor − residual) / vida útil", () => {
    expect(cuotaAnualCompleta(bien())).toBe(1200);
    expect(cuotaAnualCompleta(bien({ valorResidual: 500 }))).toBe(1100);
  });

  it("primer año: prorrata por meses desde el mes de adquisición (abril → 9 meses)", () => {
    expect(cuotaAmortizacion(bien(), 2026)).toBe(900);
    expect(cuotaAmortizacion(bien(), 2027)).toBe(1200);
  });

  it("un año anterior a la adquisición no amortiza", () => {
    expect(cuotaAmortizacion(bien(), 2025)).toBe(0);
  });

  it("hasta un mes concreto (modelo 130 del 2T: abril-junio = 3 meses)", () => {
    expect(cuotaAmortizacion(bien(), 2026, 6)).toBe(300);
    expect(cuotaAmortizacion(bien(), 2026, 3)).toBe(0); // todavía no adquirido
    expect(cuotaAmortizacion(bien(), 2026, 12)).toBe(900);
  });

  it("adquirido el 31 de diciembre: ya cuenta el mes completo", () => {
    expect(cuotaAmortizacion(bien({ fechaAdquisicion: "2026-12-31" }), 2026)).toBe(100);
  });

  it("el año bisiesto no altera la prorrata (se prorratea en doceavos)", () => {
    const a = cuotaAmortizacion(bien({ fechaAdquisicion: "2028-03-01" }), 2028); // bisiesto
    const b = cuotaAmortizacion(bien({ fechaAdquisicion: "2027-03-01" }), 2027);
    expect(a).toBe(b);
    expect(a).toBe(1000); // 10 meses × 100
  });

  it("con coeficiente máximo de tablas se usa ese porcentaje", () => {
    const b = bien({ coefPct: 25 });
    expect(tipoAnualAmortizacion(b)).toBe(0.25);
    expect(cuotaAnualCompleta(b)).toBe(1500);
  });

  it("con residual amortiza solo la base amortizable", () => {
    const b = bien({ valorResidual: 600 }); // base 5.400 → 1.080/año
    expect(amortizacionAcumulada(b, 2040)).toBe(5400);
  });

  it("acumulada a 31/12 y tope en la base amortizable", () => {
    expect(amortizacionAcumulada(bien(), 2026)).toBe(900);
    expect(amortizacionAcumulada(bien(), 2027)).toBe(2100);
    expect(amortizacionAcumulada(bien(), 2031)).toBe(6000);
    expect(amortizacionAcumulada(bien(), 2040)).toBe(6000);
  });

  it("cuadro de amortización: se detiene al agotar la base y la última cuota es el remanente", () => {
    const t = tablaAmortizacion(bien());
    expect(t.map((f) => f.anio)).toEqual([2026, 2027, 2028, 2029, 2030, 2031]);
    expect(t.map((f) => f.cuota)).toEqual([900, 1200, 1200, 1200, 1200, 300]);
    expect(t.map((f) => f.meses)).toEqual([9, 12, 12, 12, 12, 3]);
    expect(t[5]).toMatchObject({ acumulada: 6000, valorNeto: 0 });
    expect(t[0]).toMatchObject({ acumulada: 900, valorNeto: 5100 });
  });

  it("la suma de cuotas del cuadro es la base amortizable", () => {
    const t = tablaAmortizacion(bien({ valorAdquisicion: 3333.33, valorResidual: 33.33, vidaUtilAnios: 3 }));
    const suma = Math.round(t.reduce((s, f) => s + f.cuota * 100, 0));
    expect(suma).toBe(330000);
  });

  it("respeta hastaAnio", () => {
    expect(tablaAmortizacion(bien(), 2028).map((f) => f.anio)).toEqual([2026, 2027, 2028]);
  });

  it("baja del bien: amortiza hasta el mes de baja y deja de amortizar", () => {
    const b = bien({ fechaBaja: "2027-06-30" });
    expect(cuotaAmortizacion(b, 2027)).toBe(600); // enero-junio
    expect(cuotaAmortizacion(b, 2028)).toBe(0);
    expect(tablaAmortizacion(b).map((f) => f.anio)).toEqual([2026, 2027]);
  });

  it("amortizacionEjercicio suma varios bienes", () => {
    const b2 = bien({ id: "b2", fechaAdquisicion: "2026-01-10", valorAdquisicion: 1200, vidaUtilAnios: 4 });
    expect(amortizacionEjercicio([bien(), b2], 2026)).toBe(1200); // 900 + 300
    expect(amortizacionEjercicio([bien(), b2], 2026, 6)).toBe(450); // 300 + 150
  });
});
