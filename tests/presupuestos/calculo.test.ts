import { describe, expect, it } from "vitest";
import {
  TARIFAS_FABRICA,
  calcularPresupuesto,
  construirLineasFacturacion,
  ejemploReferenciaMungia,
  entradaInicial,
} from "@/lib/presupuestos/calculo";

describe("Cotizador Decenal + OCT", () => {
  it("cuadra al céntimo con la propuesta real D185926 (Seguro Decenal) y U197626 (OCT) de Mungia", () => {
    const entrada = ejemploReferenciaMungia(TARIFAS_FABRICA);
    const res = calcularPresupuesto(entrada);

    // Seguro Decenal: 200.000 € * 0,40 % = 800 € < prima mínima 1.500 €
    expect(res.decenal.tasaTotalPct).toBe(0.4);
    expect(res.decenal.primaCalculada).toBe(800);
    expect(res.decenal.aplicaPrimaMinima).toBe(true);
    expect(res.decenal.primaNeta).toBe(1500);
    expect(res.decenal.impuestos).toBe(122.25);
    expect(res.decenal.primaTotal).toBe(1622.25);
    expect(res.decenal.gastosNotariales).toBe(50);
    expect(res.decenal.totalConNotaria).toBe(1672.25);

    // Pagos fraccionados 30 % / 70 % exactos al PDF D185926
    expect(res.decenal.pagoFraccionado).toBe(true);
    expect(res.decenal.primerPago.primaNeta).toBe(450);
    expect(res.decenal.primerPago.impuestos).toBe(36.68);
    expect(res.decenal.primerPago.primaTotal).toBe(486.68);
    expect(res.decenal.segundoPago.primaNeta).toBe(1050);
    expect(res.decenal.segundoPago.impuestos).toBe(85.58);
    expect(res.decenal.segundoPago.primaTotal).toBe(1135.58);

    // OCT: Misión E = 1.848 € + IVA 21 % = 2.236,08 €, 3 pagos de 616 € + IVA
    expect(res.oct.baseImponible).toBe(1848);
    expect(res.oct.cuotaIva).toBe(388.08);
    expect(res.oct.totalConIva).toBe(2236.08);
    expect(res.oct.hitosPago.map((h) => h.base)).toEqual([616, 616, 616]);

    // Total combinado
    expect(res.totalOperacion).toBe(3908.33);
  });

  it("supera prima mínima en sumas altas y suma tasas de coberturas adicionales", () => {
    const entrada = entradaInicial(TARIFAS_FABRICA);
    entrada.obra.sumaAsegurada = 600000;
    entrada.coberturas = entrada.coberturas.map((c) =>
      c.id === "imp_cubiertas_fachadas" ? { ...c, activa: true, tasaPct: 0.15 } : c,
    );

    const res = calcularPresupuesto(entrada);
    expect(res.decenal.tasaTotalPct).toBe(0.55);
    expect(res.decenal.aplicaPrimaMinima).toBe(false);
    expect(res.decenal.primaNeta).toBe(3300);
    expect(res.decenal.impuestos).toBe(268.95);
    expect(res.decenal.primaTotal).toBe(3568.95);
  });

  it("aplica pago único en obra sin control desde inicio y suma misiones OCT opcionales", () => {
    const entrada = entradaInicial(TARIFAS_FABRICA);
    entrada.obra.tipoControl = "sin_control_inicio";
    entrada.octRecargoSinInicio = 250;
    entrada.misionesOct = entrada.misionesOct.map((m) =>
      m.id === "E_plus" ? { ...m, activa: true, cantidad: 2, precioUnitario: 300 } : m,
    );

    const res = calcularPresupuesto(entrada);
    expect(res.decenal.pagoFraccionado).toBe(false);
    expect(res.decenal.primerPago.primaTotal).toBe(1622.25);
    expect(res.decenal.segundoPago.primaTotal).toBe(0);

    // OCT: 1848 + 250 recargo + 2 * 300 piscina = 2698 €
    expect(res.oct.baseImponible).toBe(2698);
    expect(res.oct.hitosPago.reduce((s, h) => s + h.base, 0)).toBeCloseTo(2698, 2);
  });

  it("genera líneas de facturación exentas para Decenal y al 21% para OCT", () => {
    const entrada = ejemploReferenciaMungia(TARIFAS_FABRICA);
    const res = calcularPresupuesto(entrada);
    const lineas = construirLineasFacturacion(entrada, res);

    expect(lineas.length).toBe(3);
    expect(lineas[0].exento).toBe(true);
    expect(lineas[0].iva).toBe(0);
    expect(lineas[1].concepto).toContain("notariales");
    expect(lineas[2].exento).toBe(false);
    expect(lineas[2].iva).toBe(21);
  });
});
