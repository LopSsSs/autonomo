import { describe, expect, it } from "vitest";
import { estadoUmbral347, modelo347, modelo390, UMBRAL_347 } from "@/lib/fiscal";
import { factura, gasto, linea } from "./helpers";

describe("modelo 390", () => {
  it("encadena los cuatro 303 arrastrando las cuotas a compensar", () => {
    const facturas = [factura("2026-02-01", [linea(100)]), factura("2026-08-01", [linea(1000)])]; // 21 € en 1T y 210 € en 3T
    const gastos = [gasto("2026-05-01", 500, 21)]; // 105 € soportado en 2T
    const m = modelo390(facturas, gastos, 2026);
    expect(m.trimestres.map((t) => t.tipoResultado)).toEqual(["a_ingresar", "a_compensar", "a_ingresar", "cero"]);
    expect(m.trimestres[0]!.resultado).toBe(21);
    expect(m.trimestres[1]!.cuotasPendientes).toBe(105);
    // 3T: 210 − 105 compensados = 105 a ingresar
    expect(m.trimestres[2]!.compensacionAplicada).toBe(105);
    expect(m.trimestres[2]!.resultado).toBe(105);
    expect(m.ingresadoTrimestres).toBe(126);
    expect(m.resultadoAnual).toBe(126); // 231 − 105
    expect(m.pendienteCompensar).toBe(0);
  });

  it("consolida el desglose por tipos y el volumen de operaciones", () => {
    const facturas = [
      factura("2026-01-10", [linea(1000, 21), linea(200, 0, { tipo_operacion: "exento" })]),
      factura("2026-07-10", [linea(500, 10)]),
    ];
    const m = modelo390(facturas, [], 2026);
    expect(m.repercutido.porTipo.map((t) => [t.tipo, t.base, t.cuota])).toEqual([
      [21, 1000, 210],
      [10, 500, 50],
    ]);
    expect(m.repercutido.base).toBe(1500);
    expect(m.operacionesEspeciales.exentas).toBe(200);
    expect(m.volumenOperaciones).toBe(1700);
  });

  it("las cuotas pendientes del año anterior se compensan en el primer trimestre", () => {
    const m = modelo390([factura("2026-02-01", [linea(1000)])], [], 2026, 100);
    expect(m.trimestres[0]!.compensacionAplicada).toBe(100);
    expect(m.trimestres[0]!.resultado).toBe(110);
  });

  it("un saldo negativo en el 4T es a devolver", () => {
    const m = modelo390([], [gasto("2026-11-10", 1000, 21)], 2026);
    expect(m.trimestres[3]!.tipoResultado).toBe("a_devolver");
    expect(m.pendienteCompensar).toBe(0);
  });

  it("ignora facturas de otros años", () => {
    const m = modelo390([factura("2025-12-31", [linea(1000)]), factura("2027-01-01", [linea(1000)])], [], 2026);
    expect(m.repercutido.base).toBe(0);
  });
});

describe("modelo 347 · umbral de 3.005,06 €", () => {
  const venta = (importe: number, nif = "B12345678", fecha = "2026-03-10") =>
    factura(fecha, [linea(importe, 0)], { receptor_nif: nif, receptor_nombre: `Cliente ${nif}` });

  it("el umbral es 3.005,06 €", () => {
    expect(UMBRAL_347).toBe(3005.06);
  });

  it("3.005,05 € no se declara (alerta preventiva)", () => {
    const m = modelo347([venta(3005.05)], [], 2026);
    expect(m.declarables).toHaveLength(0);
    expect(m.alertas).toHaveLength(1);
    expect(m.alertas[0]!.estado).toBe("cerca");
  });

  it("por defecto solo se declara por ENCIMA de 3.005,06 € (la norma dice «superen», como la vista SQL)", () => {
    expect(modelo347([venta(3005.06)], [], 2026).declarables).toHaveLength(0);
    const m = modelo347([venta(3005.07)], [], 2026);
    expect(m.declarables).toHaveLength(1);
    expect(m.declarables[0]).toMatchObject({ clave: "B", nif: "B12345678", total: 3005.07, estado: "supera" });
  });

  it("con criterio inclusivo opcional también declara 3.005,06 €", () => {
    expect(modelo347([venta(3005.06)], [], 2026, { inclusivo: true }).declarables).toHaveLength(1);
  });

  it("estadoUmbral347 y el aviso del 80 %", () => {
    expect(estadoUmbral347(3005.05)).toBe("cerca");
    expect(estadoUmbral347(3005.06)).toBe("cerca");
    expect(estadoUmbral347(3005.06, true)).toBe("supera");
    expect(estadoUmbral347(3005.07)).toBe("supera");
    expect(estadoUmbral347(2404.05)).toBe("cerca");
    expect(estadoUmbral347(2404.04)).toBe("por_debajo");
  });

  it("incluye el IVA y el recargo en el importe y acumula operaciones del mismo NIF por trimestre", () => {
    const f1 = factura("2026-01-10", [linea(1000, 21)], { receptor_nif: "B1", receptor_nombre: "Uno" }); // 1.210
    const f2 = factura("2026-05-10", [linea(1000, 21, { cuota_recargo: 52 })], { receptor_nif: "b-1", receptor_nombre: "Uno" }); // 1.262
    const f3 = factura("2026-11-10", [linea(500, 21)], { receptor_nif: "B1", receptor_nombre: "Uno" }); // 605
    const m = modelo347([f1, f2, f3], [], 2026);
    expect(m.declarables).toHaveLength(1);
    expect(m.declarables[0]).toMatchObject({ t1: 1210, t2: 1262, t3: 0, t4: 605, total: 3077 });
  });

  it("las rectificativas restan y pueden dejar al tercero bajo el umbral", () => {
    const r = factura("2026-06-01", [linea(-1000, 0)], { tipo: "rectificativa", receptor_nif: "B12345678", receptor_nombre: "X" });
    const m = modelo347([venta(3500), r], [], 2026);
    expect(m.declarables).toHaveLength(0);
  });

  it("compras (clave A) por proveedor; excluye alquileres con retención e intracomunitarias", () => {
    const m = modelo347(
      [],
      [
        gasto("2026-01-10", 2000, 21, { proveedor_nif: "A1" }), // 2.420
        gasto("2026-04-10", 1000, 21, { proveedor_nif: "A1" }), // 1.210
        gasto("2026-02-10", 9000, 21, { proveedor_nif: "L1", tipo_retencion: "alquiler" }),
        gasto("2026-02-11", 9000, 0, { proveedor_nif: "EU1", operacion: "intracomunitaria_roi" }),
      ],
      2026,
    );
    expect(m.declarables).toHaveLength(1);
    expect(m.declarables[0]).toMatchObject({ clave: "A", nif: "A1", total: 3630 });
  });

  it("separa clave A y B para un mismo NIF", () => {
    const m = modelo347([venta(4000, "B9")], [gasto("2026-01-10", 4000, 0, { proveedor_nif: "B9" })], 2026);
    expect(m.declarables.map((d) => d.clave).sort()).toEqual(["A", "B"]);
  });

  it("sin NIF no es declarable: se lista aparte", () => {
    const m = modelo347([venta(5000, "")], [], 2026);
    expect(m.declarables).toHaveLength(0);
    expect(m.sinNif).toHaveLength(1);
  });

  it("solo cuenta operaciones del año indicado", () => {
    const m = modelo347([venta(4000, "B1", "2025-12-31")], [], 2026);
    expect(m.declarables).toHaveLength(0);
    expect(m.alertas).toHaveLength(0);
  });

  it("ordena de mayor a menor importe", () => {
    const m = modelo347([venta(3100, "B1"), venta(9000, "B2"), venta(5000, "B3")], [], 2026);
    expect(m.declarables.map((d) => d.nif)).toEqual(["B2", "B3", "B1"]);
  });
});
