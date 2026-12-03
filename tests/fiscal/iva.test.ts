import { describe, expect, it } from "vitest";
import { modelo303 } from "@/lib/fiscal";
import { factura, gasto, linea } from "./helpers";

describe("modelo 303 · IVA repercutido", () => {
  it("desglosa por tipos 21/10/4/0 y suma las cuotas", () => {
    const f = factura("2026-02-10", [linea(1000, 21), linea(500, 10), linea(200, 4), linea(100, 0)]);
    const m = modelo303([f], []);
    expect(m.repercutido.porTipo.map((t) => t.tipo)).toEqual([21, 10, 4, 0]);
    expect(m.repercutido.base).toBe(1800);
    expect(m.repercutido.cuota).toBe(268); // 210 + 50 + 8 + 0
    expect(m.repercutido.porTipo[0]).toMatchObject({ tipo: 21, base: 1000, cuota: 210 });
    expect(m.resultado).toBe(268);
    expect(m.tipoResultado).toBe("a_ingresar");
  });

  it("evita errores de coma flotante (0,1 + 0,2)", () => {
    const f = factura("2026-01-05", [linea(0.1, 21, { cuota_iva: 0.02 }), linea(0.2, 21, { cuota_iva: 0.04 })]);
    const m = modelo303([f], []);
    expect(m.repercutido.base).toBe(0.3);
    expect(m.repercutido.cuota).toBe(0.06);
  });

  it("incluye el recargo de equivalencia en el repercutido", () => {
    const f = factura("2026-03-01", [linea(1000, 21, { recargo_eq_pct: 5.2, cuota_recargo: 52 })]);
    const m = modelo303([f], []);
    expect(m.repercutido.recargo).toBe(52);
    expect(m.repercutido.porTipo[0]).toMatchObject({ baseRecargo: 1000, cuotaRecargo: 52 });
    expect(m.repercutido.total).toBe(262); // 210 + 52
    expect(m.resultado).toBe(262);
  });

  it("las rectificativas (importes negativos) restan", () => {
    const f = factura("2026-01-10", [linea(1000, 21)]);
    const r = factura("2026-02-10", [linea(-400, 21)], { tipo: "rectificativa" });
    const m = modelo303([f, r], []);
    expect(m.repercutido.base).toBe(600);
    expect(m.repercutido.cuota).toBe(126);
  });

  it("clasifica operaciones exentas, no sujetas, ROI e inversión del sujeto pasivo sin repercutir IVA", () => {
    const f = factura("2026-01-10", [
      linea(100, 0, { tipo_operacion: "exento" }),
      linea(200, 0, { tipo_operacion: "no_sujeto" }),
      linea(300, 0, { tipo_operacion: "intracomunitaria_roi" }),
      linea(400, 0, { tipo_operacion: "inversion_sujeto_pasivo" }),
      linea(50, 0, { exento: true }),
    ]);
    const m = modelo303([f], []);
    expect(m.operacionesEspeciales).toEqual({ exentas: 150, noSujetas: 200, entregasIntracomunitarias: 300, inversionSujetoPasivo: 400 });
    expect(m.repercutido.total).toBe(0);
  });
});

describe("modelo 303 · IVA soportado", () => {
  it("deduce el IVA de una factura completa afecta", () => {
    const m = modelo303([factura("2026-01-10", [linea(1000)])], [gasto("2026-01-15", 100, 21)]);
    expect(m.soportado.cuota).toBe(21);
    expect(m.soportado.base).toBe(100);
    expect(m.resultado).toBe(189); // 210 − 21
  });

  it("un ticket simplificado NO deduce IVA", () => {
    const ticket = gasto("2026-01-15", 100, 21, { tipo_documento: "ticket_simplificado", iva_deducible: true });
    const m = modelo303([factura("2026-01-10", [linea(1000)])], [ticket]);
    expect(m.soportado.cuota).toBe(0);
    expect(m.noDeducible.tickets).toBe(21);
    expect(m.resultado).toBe(210);
    expect(m.avisos.some((a) => a.includes("tickets"))).toBe(true);
  });

  it("aplica deducible_pct a base e IVA (afección parcial)", () => {
    const m = modelo303([], [gasto("2026-01-15", 200, 21, { deducible_pct: 50 })]);
    expect(m.soportado.base).toBe(100);
    expect(m.soportado.cuota).toBe(21);
    expect(m.noDeducible.parcial).toBe(21);
  });

  it("no deduce IVA de gastos no afectos ni con iva_deducible = false ni documentos que no son factura", () => {
    const m = modelo303(
      [],
      [
        gasto("2026-01-15", 100, 21, { afecto_actividad: false }),
        gasto("2026-01-16", 100, 21, { iva_deducible: false }),
        gasto("2026-01-17", 100, 21, { tipo_documento: "otro" }),
      ],
    );
    expect(m.soportado.cuota).toBe(0);
    expect(m.noDeducible.noAfecto).toBe(21);
    expect(m.noDeducible.sinDerecho).toBe(42);
  });

  it("desglosa el soportado por tipo y separa los bienes de inversión", () => {
    const m = modelo303(
      [],
      [gasto("2026-01-15", 100, 21), gasto("2026-01-16", 100, 10), gasto("2026-01-17", 4000, 21, { es_bien_inversion: true })],
    );
    expect(m.soportado.porTipo.map((t) => [t.tipo, t.cuota])).toEqual([
      [21, 861],
      [10, 10],
    ]);
    expect(m.soportado.cuotaBienesInversion).toBe(840);
    expect(m.soportado.cuota).toBe(871);
  });

  it("deduce el IVA a partir de cuota/base cuando falta gastos_iva", () => {
    const g = gasto("2026-01-15", 100, 10, { ivas: [] });
    const m = modelo303([], [g]);
    expect(m.soportado.porTipo[0]).toMatchObject({ tipo: 10, cuota: 10 });
  });
});

describe("modelo 303 · ROI e inversión del sujeto pasivo", () => {
  it("autorrepercute y deduce: efecto neto 0", () => {
    const g = gasto("2026-02-01", 1000, 0, { operacion: "intracomunitaria_roi", ivas: [] });
    const m = modelo303([], [g]);
    expect(m.autorepercusion).toEqual({ base: 1000, cuota: 210, cuotaDeducible: 210 });
    expect(m.repercutido.total).toBe(210);
    expect(m.soportado.cuota).toBe(210);
    expect(m.resultado).toBe(0);
    expect(m.tipoResultado).toBe("cero");
  });

  it("si el IVA no es deducible, queda a ingresar", () => {
    const g = gasto("2026-02-01", 1000, 0, { operacion: "inversion_sujeto_pasivo", iva_deducible: false, ivas: [] });
    const m = modelo303([], [g]);
    expect(m.resultado).toBe(210);
    expect(m.noDeducible.sinDerecho).toBe(210);
  });
});

describe("modelo 303 · compensación y resultado", () => {
  const f = factura("2026-04-10", [linea(1000)]); // 210 de IVA repercutido

  it("compensa cuotas de trimestres anteriores hasta agotarlas", () => {
    const m = modelo303([f], [], 50);
    expect(m.compensacionAplicada).toBe(50);
    expect(m.resultado).toBe(160);
    expect(m.cuotasPendientes).toBe(0);
  });

  it("si las cuotas a compensar superan el resultado, el resto queda pendiente", () => {
    const m = modelo303([f], [], 300);
    expect(m.compensacionAplicada).toBe(210);
    expect(m.resultado).toBe(0);
    expect(m.tipoResultado).toBe("cero");
    expect(m.cuotasPendientes).toBe(90);
  });

  it("resultado negativo en 1T-3T es a compensar y se suma a lo pendiente", () => {
    const m = modelo303([], [gasto("2026-04-10", 500, 21)], 10, { anio: 2026, trimestre: 2 });
    expect(m.resultado).toBe(-105);
    expect(m.tipoResultado).toBe("a_compensar");
    expect(m.cuotasPendientes).toBe(115);
  });

  it("resultado negativo en el 4T es a devolver (incluye lo pendiente)", () => {
    const m = modelo303([], [gasto("2026-11-10", 500, 21)], 10, { anio: 2026, trimestre: 4 });
    expect(m.tipoResultado).toBe("a_devolver");
    expect(m.resultado).toBe(-115);
    expect(m.cuotasPendientes).toBe(0);
  });

  it("con periodo filtra por trimestre", () => {
    const q1 = factura("2026-02-01", [linea(100)]);
    const q2 = factura("2026-05-01", [linea(1000)]);
    const m = modelo303([q1, q2], [], 0, { anio: 2026, trimestre: 2 });
    expect(m.repercutido.base).toBe(1000);
    expect(m.periodo).toEqual({ anio: 2026, trimestre: 2 });
  });
});
