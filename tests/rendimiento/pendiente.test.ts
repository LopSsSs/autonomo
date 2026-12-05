import { describe, expect, it } from "vitest";
import { pendienteDe } from "@/features/facturacion/pendiente";

const base = { tipo: "factura", estado: "enviada", emitido_at: "2026-12-01T10:00:00Z", total: "121.00", pagos: [] as { importe: number | string }[] };

describe("pendienteDe (mismo criterio que v_cobros_pendientes)", () => {
  it("factura emitida sin pagos: todo pendiente", () => expect(pendienteDe(base)).toBe(121));
  it("resta los pagos parciales y redondea al céntimo", () =>
    expect(pendienteDe({ ...base, pagos: [{ importe: "50.10" }, { importe: 20.2 }] })).toBe(50.7));
  it("pagada del todo o de más: 0", () => {
    expect(pendienteDe({ ...base, pagos: [{ importe: 121 }] })).toBe(0);
    expect(pendienteDe({ ...base, pagos: [{ importe: 130 }] })).toBe(0);
  });
  it("borradores, anuladas, presupuestos y albaranes no cuentan", () => {
    expect(pendienteDe({ ...base, emitido_at: null })).toBe(0);
    expect(pendienteDe({ ...base, estado: "anulada" })).toBe(0);
    expect(pendienteDe({ ...base, tipo: "presupuesto" })).toBe(0);
    expect(pendienteDe({ ...base, tipo: "albaran" })).toBe(0);
  });
  it("rectificativa emitida sí cuenta; pagos null equivale a sin pagos", () =>
    expect(pendienteDe({ ...base, tipo: "rectificativa", pagos: null })).toBe(121));
});
