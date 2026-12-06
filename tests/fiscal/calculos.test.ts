import { describe, expect, it } from "vitest";
import { calcularFiscal, cuotaRETAAcumulada, type DatosFiscales, type PerfilCalculo } from "@/features/fiscal/calculos";
import { factura, gasto, linea } from "./helpers";

const perfil: PerfilCalculo = { autonomo: true, directaSimplificada: true, dificilJustificacion: true, cuotaMensualReta: 300 };

const vacio = (): DatosFiscales => ({ facturas: [], gastos: [], bienes: [], cuotas: [] });
const conArchivo = (g: ReturnType<typeof gasto>) => ({ ...g, archivo_path: null });

/** 1T: 10.000 € con 15 % de retención · 2T: 5.000 € sin retención · gasto de 2.000 € en el 1T. */
function datosBase(): DatosFiscales {
  return {
    ...vacio(),
    facturas: [
      factura("2026-02-10", [linea(10000, 21, { irpf_pct: 15, retencion: 1500 })]),
      factura("2026-05-10", [linea(5000, 21)]),
    ],
    gastos: [conArchivo(gasto("2026-02-15", 2000, 21))],
  };
}

describe("cuota de autónomo (RETA)", () => {
  it("prioriza las cuotas registradas; después los gastos; después el perfil", () => {
    const cuotas = [
      { periodo: "2026-01-01", importe: 200 },
      { periodo: "2026-02-01", importe: 200 },
      { periodo: "2026-04-01", importe: 200 },
    ];
    expect(cuotaRETAAcumulada({ cuotas, gastos: [] }, perfil, 2026, 1)).toEqual({ importe: 400, origen: "cuotas" });
    expect(cuotaRETAAcumulada({ cuotas, gastos: [] }, perfil, 2026, 2)).toEqual({ importe: 600, origen: "cuotas" });

    const gastos = [conArchivo(gasto("2026-01-31", 290, 0, { categoria: "cuota_autonomo" }))];
    expect(cuotaRETAAcumulada({ cuotas: [], gastos }, perfil, 2026, 1)).toEqual({ importe: 290, origen: "gastos" });

    expect(cuotaRETAAcumulada({ cuotas: [], gastos: [] }, perfil, 2026, 2)).toEqual({ importe: 1800, origen: "perfil" });
    expect(cuotaRETAAcumulada({ cuotas: [], gastos: [] }, { ...perfil, cuotaMensualReta: 0 }, 2026, 2)).toEqual({ importe: 0, origen: "ninguna" });
  });
});

describe("cadena de pagos fraccionados del 130", () => {
  it("1T con retenciones superiores al 20 %: no se ingresa nada", () => {
    const r = calcularFiscal(datosBase(), perfil, 2026, 1);
    // previo = 10.000 − 2.000 − 900 = 7.100 · difícil 710 (10 % en 2026) · neto 6.390 · 20 % = 1.278 < retenciones 1.500
    expect(r.modelo130).toMatchObject({ rendimientoPrevio: 7100, dificilJustificacion: 710, cuota20: 1278, aIngresar: 0, arrastre: 222 });
    expect(r.origenRETA).toBe("perfil");
  });

  it("2T: acumulado desde enero y pagos previos del 1T", () => {
    const r = calcularFiscal(datosBase(), perfil, 2026, 2);
    // previo = 15.000 − 2.000 − 1.800 = 11.200 · difícil 1.120 · neto 10.080 · 20 % = 2.016 · − 1.500
    expect(r.modelo130).toMatchObject({ rendimientoPrevio: 11200, cuota20: 2016, pagosPrevios: 0, aIngresar: 516 });
    expect(r.pagosPrevios130).toBe(0);
  });

  it("3T: resta lo ingresado en el 2T", () => {
    const r = calcularFiscal(datosBase(), perfil, 2026, 3);
    expect(r.pagosPrevios130).toBe(516);
    // 20 % de (15.000 − 2.000 − 2.700 − 10 %) = 1.854 − 1.500 − 516 < 0
    expect(r.modelo130).toMatchObject({ cuota20: 1854, aIngresar: 0 });
  });

  it("permite sustituir los pagos previos por la cifra real ingresada", () => {
    const r = calcularFiscal(datosBase(), perfil, 2026, 2, { pagosPrevios130: 100 });
    expect(r.modelo130).toMatchObject({ pagosPrevios: 100, aIngresar: 416 });
    expect(r.pagosPrevios130).toBe(100);
  });

  it("regla del 70 % del año anterior cumplida: exento del 130 y sin pagos encadenados", () => {
    const datos = datosBase();
    datos.facturas.push(factura("2025-06-01", [linea(1000, 21, { irpf_pct: 15, retencion: 150 })]));
    const r = calcularFiscal(datos, perfil, 2026, 2);
    expect(r.regla70.anterior).toMatchObject({ exento: true, porcentaje: 100 });
    expect(r.modelo130).toMatchObject({ exentoRegla70: true, aIngresar: 0, aIngresarTeorico: 516 });
    expect(calcularFiscal(datos, perfil, 2026, 3).pagosPrevios130).toBe(0);
  });

  it("regla del 70 % al 69,9 %: debe presentar", () => {
    const datos = datosBase();
    datos.facturas.push(
      factura("2025-03-01", [linea(699, 21, { irpf_pct: 15, retencion: 104.85 })]),
      factura("2025-04-01", [linea(301, 21)]),
    );
    const r = calcularFiscal(datos, perfil, 2026, 2);
    expect(r.regla70.anterior).toMatchObject({ exento: false, porcentaje: 69.9 });
    expect(r.modelo130?.aIngresar).toBe(516);
  });

  it("sin difícil justificación (directa normal) no se aplica el 5 %", () => {
    const r = calcularFiscal(datosBase(), { ...perfil, directaSimplificada: false }, 2026, 1);
    expect(r.modelo130?.dificilJustificacion).toBe(0);
  });

  it("incluye la amortización devengada hasta el trimestre", () => {
    const datos = datosBase();
    datos.bienes = [
      { id: "b", descripcion: "Equipo", fechaAdquisicion: "2026-01-10", valorAdquisicion: 12000, valorResidual: 0, vidaUtilAnios: 4 },
    ];
    const r = calcularFiscal(datos, perfil, 2026, 2);
    expect(r.amortizaciones).toBe(1500); // 6 meses × 250
    expect(r.modelo130?.gastosTotales).toBe(2000 + 1800 + 1500);
  });
});

describe("IVA encadenado entre trimestres y años", () => {
  it("compensa en el 303 las cuotas pendientes del año anterior", () => {
    const datos = vacio();
    datos.gastos = [conArchivo(gasto("2025-05-10", 1000, 21))]; // 210 € soportado en el 2T de 2025
    datos.facturas = [factura("2025-11-10", [linea(100, 21)]), factura("2026-02-10", [linea(1000, 21)])];
    const r = calcularFiscal(datos, perfil, 2026, 1);
    // 2025: 2T a compensar 210 → 4T 21 € de IVA compensados → pendientes 189
    expect(r.pendienteAnioAnterior).toBe(189);
    expect(r.modelo303).toMatchObject({ compensacionAplicada: 189, resultado: 21, tipoResultado: "a_ingresar" });
  });

  it("un saldo a devolver en el 4T del año anterior no se arrastra", () => {
    const datos = vacio();
    datos.gastos = [conArchivo(gasto("2025-11-10", 1000, 21))];
    expect(calcularFiscal(datos, perfil, 2026, 1).pendienteAnioAnterior).toBe(0);
  });

  it("el 303 del trimestre elegido arrastra el saldo de los anteriores", () => {
    const datos = vacio();
    datos.gastos = [conArchivo(gasto("2026-02-10", 500, 21))]; // 105 € a compensar tras el 1T
    datos.facturas = [factura("2026-05-10", [linea(1000, 21)])];
    const r = calcularFiscal(datos, perfil, 2026, 2);
    expect(r.modelo303).toMatchObject({ compensacionAplicada: 105, resultado: 105 });
  });
});

describe("modelos que dependen del tipo de contribuyente", () => {
  it("una sociedad no tiene 130 ni 100", () => {
    const r = calcularFiscal(datosBase(), { ...perfil, autonomo: false }, 2026, 2);
    expect(r.modelo130).toBeNull();
    expect(r.modelo100).toBeNull();
    expect(r.modelo303.repercutido.base).toBe(5000);
  });

  it("la Renta usa los pagos fraccionados de los cuatro trimestres", () => {
    const r = calcularFiscal(datosBase(), perfil, 2026, 1);
    expect(r.modelo100?.pagosFraccionados).toBe(516);
    expect(r.modelo100?.retenciones).toBe(1500);
  });

  it("calcula 347, 111 y 115 con los datos cargados", () => {
    const datos = datosBase();
    datos.gastos.push(
      conArchivo(gasto("2026-02-20", 1000, 21, { tipo_retencion: "profesional", retencion_irpf: 150, proveedor_nif: "12345678Z" })),
    );
    const r = calcularFiscal(datos, perfil, 2026, 1);
    expect(r.modelo111.profesionales).toMatchObject({ perceptores: 1, retenciones: 150 });
    expect(r.modelo115.aIngresar).toBe(0);
    expect(r.modelo347.declarables.map((d) => d.nif)).toContain("B12345678"); // cliente con 18.150 € (IVA incl.)
  });
});
