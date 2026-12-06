import { describe, expect, it } from "vitest";
import {
  aplicarSustituciones,
  gastoDeducibleIRPF,
  modelo190,
  modelo180,
  modelo303,
  modelo347,
  modelo349,
  type FacturaEmitida,
} from "@/lib/fiscal";
import { ajustarInhabil, festivosNacionales } from "@/lib/fiscal/plazos";
import { factura, gasto, linea } from "./helpers";

describe("rectificativas por sustitución", () => {
  it("S (80) sobre F (100) da efecto neto −20 en el 303", () => {
    const f = factura("2026-01-10", [linea(100, 21)], { id: "orig" });
    const s = factura("2026-02-10", [linea(80, 21)], { tipo: "rectificativa", rectifica_a_id: "orig", tipo_rectificativa: "S" });
    const { facturas, sinOriginal } = aplicarSustituciones([f, s]);
    expect(sinOriginal).toEqual([]);
    const m = modelo303(facturas, []);
    expect(m.repercutido.base).toBe(80); // 100 (original) + (80 − 100) (sustitutiva) = 80
    expect(m.repercutido.cuota).toBe(16.8);
  });
  it("I (por diferencias) no se toca", () => {
    const f = factura("2026-01-10", [linea(100, 21)], { id: "orig" });
    const i = factura("2026-02-10", [linea(-20, 21)], { tipo: "rectificativa", rectifica_a_id: "orig", tipo_rectificativa: "I" });
    const { facturas } = aplicarSustituciones([f, i]);
    expect(modelo303(facturas, []).repercutido.base).toBe(80);
  });
  it("sin original cargada lo avisa", () => {
    const s: FacturaEmitida = factura("2026-02-10", [linea(80, 21)], { tipo: "rectificativa", rectifica_a_id: "falta", tipo_rectificativa: "S" });
    expect(aplicarSustituciones([s]).sinOriginal).toEqual([s.numero]);
  });
});

describe("doble % deducible IVA / IRPF", () => {
  it("sin %IRPF se comporta como antes", () => {
    expect(gastoDeducibleIRPF(gasto("2026-03-01", 100, 21, { deducible_pct: 50 }))).toBe(50);
  });
  it("turismo: IVA 50 %, IRPF 0 % → no hay gasto IRPF", () => {
    expect(gastoDeducibleIRPF(gasto("2026-03-01", 100, 21, { deducible_pct: 50, deducible_irpf_pct: 0 }))).toBe(0);
  });
  it("IRPF 30 % con IVA 100 %: el IVA recuperado no resta de la base → 30", () => {
    expect(gastoDeducibleIRPF(gasto("2026-03-01", 100, 21, { deducible_pct: 100, deducible_irpf_pct: 30 }))).toBe(30);
  });
});

describe("303 · 4T saldo negativo", () => {
  const g = gasto("2026-11-10", 1000, 21);
  it("por defecto devuelve", () => {
    expect(modelo303([], [g], 0, { anio: 2026, trimestre: 4 }).tipoResultado).toBe("a_devolver");
  });
  it("si se elige compensar, queda a compensar", () => {
    const m = modelo303([], [g], 0, { anio: 2026, trimestre: 4 }, { saldo4T: "compensar" });
    expect(m.tipoResultado).toBe("a_compensar");
    expect(m.cuotasPendientes).toBe(210);
  });
});

describe("347 excluye compras con retención", () => {
  it("el profesional con retención va al 190, no al 347", () => {
    const g = gasto("2026-03-01", 5000, 21, { tipo_retencion: "profesional", retencion_irpf: 750 });
    expect(modelo347([], [g], 2026).declarables).toHaveLength(0);
  });
});

describe("modelos 190, 180 y 349", () => {
  it("190 agrupa por perceptor y clave", () => {
    const a = gasto("2026-02-01", 1000, 21, { tipo_retencion: "profesional", retencion_irpf: 150, proveedor_nif: "12345678Z" });
    const b = gasto("2026-05-01", 500, 21, { tipo_retencion: "profesional", retencion_irpf: 75, proveedor_nif: "12345678Z" });
    const c = gasto("2026-06-01", 800, 21, { tipo_retencion: "trabajo", retencion_irpf: 80, proveedor_nif: "87654321X" });
    const m = modelo190([a, b, c], 2026);
    expect(m.perceptores).toHaveLength(2);
    expect(m.totalPercepciones).toBe(2300);
    expect(m.totalRetenciones).toBe(305);
  });
  it("190 lista aparte a los perceptores sin NIF", () => {
    const a = gasto("2026-02-01", 100, 21, { tipo_retencion: "profesional", retencion_irpf: 15, proveedor_nif: null });
    const m = modelo190([a], 2026);
    expect(m.perceptores).toHaveLength(0);
    expect(m.sinNif).toHaveLength(1);
    expect(m.avisos.length).toBe(1);
  });
  it("180 suma alquileres por arrendador", () => {
    const a = gasto("2026-01-05", 1000, 21, { tipo_retencion: "alquiler", retencion_irpf: 190, proveedor_nif: "11111111H" });
    const b = gasto("2026-04-05", 1000, 21, { tipo_retencion: "alquiler", retencion_irpf: 190, proveedor_nif: "11111111H" });
    const m = modelo180([a, b], 2026);
    expect(m.arrendadores).toHaveLength(1);
    expect(m.totalBase).toBe(2000);
    expect(m.totalRetenciones).toBe(380);
  });
  it("349 separa entregas y adquisiciones", () => {
    const f = factura("2026-02-01", [linea(1000, 0, { tipo_operacion: "intracomunitaria_roi" })], { receptor_nif: "FR12345678901" });
    const g = gasto("2026-02-05", 400, 21, { operacion: "intracomunitaria_roi", proveedor_nif: "DE123456789" });
    const m = modelo349([f], [g], { anio: 2026, trimestre: 1 });
    expect(m.totalEntregas).toBe(1000);
    expect(m.totalAdquisiciones).toBe(400);
    expect(m.operaciones).toHaveLength(2);
  });
});

describe("plazos con festivos", () => {
  it("incluye Viernes Santo 2026 (3 de abril) y el 12 de octubre", () => {
    const f = festivosNacionales(2026);
    expect(f.has("2026-04-03")).toBe(true);
    expect(f.has("2026-10-12")).toBe(true);
  });
  it("20 de octubre cae en martes y no se mueve; 12-oct lunes festivo pasa al martes", () => {
    expect(ajustarInhabil("2026-10-20")).toBe("2026-10-20");
    expect(ajustarInhabil("2026-10-12")).toBe("2026-10-13");
  });
  it("sábado → lunes", () => {
    expect(ajustarInhabil("2026-12-05")).toBe("2026-12-07");
  });
});

import { minoracion130, modelo130, parametrosDificilJustificacion } from "@/lib/fiscal";

describe("RDL 43/2026 y minoración del 130", () => {
  it("difícil justificación: 10 % y 3.000 € solo en 2026", () => {
    expect(parametrosDificilJustificacion(2026)).toEqual({ pct: 10, max: 3000 });
    expect(parametrosDificilJustificacion(2025)).toEqual({ pct: 5, max: 2000 });
    expect(parametrosDificilJustificacion(2027)).toEqual({ pct: 5, max: 2000 });
  });
  it("tramos de la casilla 13", () => {
    expect([8999, 9000, 9000.01, 10000, 11000, 12000, 12000.01].map(minoracion130)).toEqual([100, 100, 75, 75, 50, 25, 0]);
    expect(minoracion130(null)).toBe(0);
  });
  it("la minoración reduce el pago pero no por debajo de 0", () => {
    const base = { anio: 2026, trimestre: 1 as const, ingresos: 1000, gastos: 0, cuotaRETA: 0, amortizaciones: 0, retencionesSoportadas: 0, pagosPrevios: 0, dificilJustificacion: false };
    expect(modelo130({ ...base, rendimientoNetoAnioAnterior: 8000 }).aIngresar).toBe(100); // 200 − 100
    expect(modelo130({ ...base, ingresos: 300, rendimientoNetoAnioAnterior: 8000 }).aIngresar).toBe(0); // 60 − 100 → 0
    expect(modelo130({ ...base }).avisos.some((a) => a.includes("rendimiento neto del año anterior"))).toBe(true);
  });
});

describe("autorrepercusión ROI/ISP (auditoría 06-12)", () => {
  it("recorre todas las líneas, respeta el tipo y suma la base deducible", () => {
    const g = gasto("2026-03-01", 0, 0, {
      operacion: "intracomunitaria_roi",
      ivas: [
        { iva_pct: 21, base: 100, cuota: 0 },
        { iva_pct: 10, base: 200, cuota: 0 },
      ],
    });
    const m = modelo303([], [g]);
    expect(m.autorepercusion.cuota).toBe(41); // 21 + 20
    expect(m.autorepercusion.cuotaDeducible).toBe(41);
    expect(m.soportado.base).toBe(300);
    expect(m.resultadoPrevio).toBe(0); // se devenga y se deduce en el mismo periodo
  });
});
