import { describe, expect, it } from "vitest";
import {
  aplicarEscala,
  ESCALA_ESTATAL_GENERAL,
  gastoDeducibleIRPF,
  gastosAcumulados,
  ingresosAcumulados,
  ingresosProfesionales,
  modelo100,
  modelo130,
  regla70,
  regla70Ejercicio,
  retencionesAcumuladas,
} from "@/lib/fiscal";
import { factura, gasto, linea } from "./helpers";

describe("regla del 70 %", () => {
  it("69,9 % → no exento (y calcula cuánto falta)", () => {
    const r = regla70(1000, 699);
    expect(r.porcentaje).toBe(69.9);
    expect(r.exento).toBe(false);
    expect(r.faltaParaExencion).toBe(3.34);
    // Con ese importe adicional con retención ya se alcanza el 70 %
    expect(regla70(1000 + 3.34, 699 + 3.34).exento).toBe(true);
  });

  it("70 % exacto → exento (límite inclusivo)", () => {
    const r = regla70(1000, 700);
    expect(r.porcentaje).toBe(70);
    expect(r.exento).toBe(true);
    expect(r.faltaParaExencion).toBe(0);
  });

  it("70,1 % → exento", () => {
    const r = regla70(1000, 701);
    expect(r.porcentaje).toBe(70.1);
    expect(r.exento).toBe(true);
  });

  it("sin ingresos el año anterior no hay exención", () => {
    const r = regla70(0, 0);
    expect(r.exento).toBe(false);
    expect(r.porcentaje).toBe(0);
    expect(r.faltaParaExencion).toBe(0);
  });

  it("compara en céntimos enteros (sin errores de coma flotante)", () => {
    expect(regla70(0.1 + 0.2, 0.21).exento).toBe(true); // 0,30 € y 0,21 € = 70 %
  });
});

describe("ingresos profesionales y regla del 70 % por ejercicio", () => {
  const facturas = [
    factura("2025-03-01", [linea(700, 21, { irpf_pct: 15, retencion: 105 })]),
    factura("2025-06-01", [linea(300, 21)]),
    // Línea empresarial: no cuenta para la regla
    factura("2025-07-01", [linea(5000, 21, { profesional: false })]),
    factura("2026-02-01", [linea(100, 21, { irpf_pct: 15, retencion: 15 }), linea(100, 21)]),
  ];

  it("solo cuenta las líneas profesionales y las que llevan retención", () => {
    expect(ingresosProfesionales(facturas, 2025)).toEqual({ total: 1000, conRetencion: 700 });
  });

  it("regla70Ejercicio separa el año anterior (decide) del actual (en curso)", () => {
    const r = regla70Ejercicio(facturas, 2026);
    expect(r.anterior.exento).toBe(true);
    expect(r.anterior.porcentaje).toBe(70);
    expect(r.actual.porcentaje).toBe(50);
    expect(r.actual.exento).toBe(false);
  });
});

describe("acumulados del ejercicio", () => {
  const facturas = [
    factura("2026-01-15", [linea(1000, 21, { irpf_pct: 15, retencion: 150 })]),
    factura("2026-05-15", [linea(2000, 21, { irpf_pct: 15, retencion: 300 })]),
    factura("2026-08-15", [linea(500, 21)]),
    factura("2025-12-31", [linea(9999, 21)]),
  ];

  it("ingresos y retenciones hasta el trimestre, sin mezclar años", () => {
    expect(ingresosAcumulados(facturas, 2026, 1)).toBe(1000);
    expect(ingresosAcumulados(facturas, 2026, 2)).toBe(3000);
    expect(ingresosAcumulados(facturas, 2026, 4)).toBe(3500);
    expect(retencionesAcumuladas(facturas, 2026, 2)).toBe(450);
    expect(retencionesAcumuladas(facturas, 2026, 1)).toBe(150);
  });

  it("las rectificativas restan de los ingresos", () => {
    const rect = factura("2026-02-01", [linea(-200, 21)], { tipo: "rectificativa" });
    expect(ingresosAcumulados([...facturas, rect], 2026, 1)).toBe(800);
  });
});

describe("gasto deducible en IRPF", () => {
  it("factura completa: solo la base (el IVA se recupera)", () => {
    expect(gastoDeducibleIRPF(gasto("2026-01-10", 100, 21))).toBe(100);
  });

  it("ticket simplificado: el IVA no recuperable forma parte del gasto", () => {
    expect(gastoDeducibleIRPF(gasto("2026-01-10", 100, 21, { tipo_documento: "ticket_simplificado", iva_deducible: false }))).toBe(121);
  });

  it("aplica el % de afección y excluye no afectos, bienes de inversión y cuota de autónomo", () => {
    expect(gastoDeducibleIRPF(gasto("2026-01-10", 100, 21, { deducible_pct: 50 }))).toBe(50);
    expect(gastoDeducibleIRPF(gasto("2026-01-10", 100, 21, { afecto_actividad: false }))).toBe(0);
    expect(gastoDeducibleIRPF(gasto("2026-01-10", 4000, 21, { es_bien_inversion: true }))).toBe(0);
    expect(gastoDeducibleIRPF(gasto("2026-01-10", 300, 0, { categoria: "cuota_autonomo" }))).toBe(0);
  });

  it("gastosAcumulados suma hasta el trimestre", () => {
    const gs = [gasto("2026-01-10", 100), gasto("2026-05-10", 200), gasto("2026-11-10", 400)];
    expect(gastosAcumulados(gs, 2026, 1)).toBe(100);
    expect(gastosAcumulados(gs, 2026, 2)).toBe(300);
    expect(gastosAcumulados(gs, 2026, 4)).toBe(700);
  });
});

describe("modelo 130", () => {
  const base = { anio: 2026, trimestre: 2 as const, ingresos: 10000, gastos: 4000, cuotaRETA: 1000, amortizaciones: 0 };

  it("con retenciones y pagos previos: 20 % del neto − retenciones − pagos", () => {
    const m = modelo130({ ...base, retencionesSoportadas: 300, pagosPrevios: 200, dificilJustificacion: true });
    expect(m.rendimientoPrevio).toBe(5000);
    expect(m.dificilJustificacion).toBe(250);
    expect(m.rendimientoNeto).toBe(4750);
    expect(m.cuota20).toBe(950);
    expect(m.resultadoBruto).toBe(450);
    expect(m.aIngresar).toBe(450);
    expect(m.exentoRegla70).toBe(false);
  });

  it("sin difícil justificación el neto es el rendimiento previo", () => {
    const m = modelo130({ ...base, retencionesSoportadas: 300, pagosPrevios: 200, dificilJustificacion: false });
    expect(m.dificilJustificacion).toBe(0);
    expect(m.cuota20).toBe(1000);
    expect(m.aIngresar).toBe(500);
  });

  it("difícil justificación limitada a 2.000 €", () => {
    const m = modelo130({
      ...base, ingresos: 100000, gastos: 0, cuotaRETA: 0, retencionesSoportadas: 0, pagosPrevios: 0, dificilJustificacion: true,
    });
    expect(m.dificilJustificacion).toBe(2000);
    expect(m.rendimientoNeto).toBe(98000);
    expect(m.cuota20).toBe(19600);
    expect(m.avisos.some((a) => a.includes("2.000"))).toBe(true);
  });

  it("incluye amortizaciones y cuota RETA en los gastos", () => {
    const m = modelo130({ ...base, amortizaciones: 500, retencionesSoportadas: 0, pagosPrevios: 0, dificilJustificacion: false });
    expect(m.gastosTotales).toBe(5500);
    expect(m.rendimientoPrevio).toBe(4500);
    expect(m.aIngresar).toBe(900);
  });

  it("si retenciones y pagos superan el 20 % ingresa 0 y arrastra el exceso", () => {
    const m = modelo130({ ...base, retencionesSoportadas: 1500, pagosPrevios: 200, dificilJustificacion: true });
    expect(m.resultadoBruto).toBe(-750);
    expect(m.aIngresar).toBe(0);
    expect(m.arrastre).toBe(750);
  });

  it("rendimiento negativo: sin pago fraccionado", () => {
    const m = modelo130({ ...base, ingresos: 1000, gastos: 5000, retencionesSoportadas: 0, pagosPrevios: 0, dificilJustificacion: true });
    expect(m.rendimientoNeto).toBeLessThan(0);
    expect(m.cuota20).toBe(0);
    expect(m.aIngresar).toBe(0);
  });

  it("regla del 70 % cumplida: exento (a ingresar 0) aunque el importe teórico sea positivo", () => {
    const m = modelo130({
      ...base, retencionesSoportadas: 300, pagosPrevios: 200, dificilJustificacion: true, regla70: regla70(1000, 700),
    });
    expect(m.exentoRegla70).toBe(true);
    expect(m.aIngresarTeorico).toBe(450);
    expect(m.aIngresar).toBe(0);
    expect(m.avisos.some((a) => a.includes("70"))).toBe(true);
  });

  it("regla del 70 % no cumplida (69,9 %): debe presentar", () => {
    const m = modelo130({
      ...base, retencionesSoportadas: 300, pagosPrevios: 200, dificilJustificacion: true, regla70: regla70(1000, 699),
    });
    expect(m.exentoRegla70).toBe(false);
    expect(m.aIngresar).toBe(450);
  });
});

describe("modelo 100 · previsión de la renta", () => {
  it("aplica la escala por tramos y resta el mínimo personal", () => {
    expect(aplicarEscala(12450, ESCALA_ESTATAL_GENERAL)).toBe(1182.75);
    expect(aplicarEscala(16150, ESCALA_ESTATAL_GENERAL)).toBe(1626.75);
    expect(aplicarEscala(0, ESCALA_ESTATAL_GENERAL)).toBe(0);
    expect(aplicarEscala(-5, ESCALA_ESTATAL_GENERAL)).toBe(0);
  });

  it("calcula cuota íntegra y resultado (a ingresar)", () => {
    const m = modelo100({
      anio: 2026, ingresos: 30000, gastos: 10000, cuotaRETA: 3000, amortizaciones: 0,
      dificilJustificacion: true, retenciones: 1000, pagosFraccionados: 500,
    });
    expect(m.esEstimacion).toBe(true);
    expect(m.rendimientoPrevio).toBe(17000);
    expect(m.dificilJustificacion).toBe(850);
    expect(m.rendimientoNeto).toBe(16150);
    expect(m.cuotaEstatal).toBe(1099.5);
    expect(m.cuotaAutonomica).toBe(1099.5);
    expect(m.cuotaIntegra).toBe(2199);
    expect(m.resultado).toBe(699);
    expect(m.tipoMedio).toBe(13.62);
  });

  it("resultado negativo = a devolver", () => {
    const m = modelo100({
      anio: 2026, ingresos: 30000, gastos: 10000, cuotaRETA: 3000, amortizaciones: 0,
      dificilJustificacion: true, retenciones: 3000, pagosFraccionados: 500,
    });
    expect(m.resultado).toBe(-1301);
  });

  it("base por debajo del mínimo personal: cuota 0", () => {
    const m = modelo100({
      anio: 2026, ingresos: 6000, gastos: 1000, cuotaRETA: 0, amortizaciones: 0,
      dificilJustificacion: false, retenciones: 0, pagosFraccionados: 0,
    });
    expect(m.cuotaIntegra).toBe(0);
  });
});
