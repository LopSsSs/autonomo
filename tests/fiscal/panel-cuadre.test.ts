import { describe, expect, it } from "vitest";
import { calcularFiscal, resumenPanelFiscal, type DatosFiscales } from "@/features/fiscal/calculos";

const linea = (base: number, op: "general" | "intracomunitaria_roi" = "general") => ({
  base, iva_pct: op === "general" ? 21 : 0, cuota_iva: op === "general" ? Math.round(base * 21) / 100 : 0, recargo_eq_pct: null,
  cuota_recargo: 0, irpf_pct: 15, retencion: Math.round(base * 15) / 100, tipo_operacion: op, exento: false, profesional: true,
});
const gasto = (id: string, fecha: string, base: number, extra: Record<string, unknown> = {}) => ({
  id, fecha, proveedor_nif: "B11111111", proveedor_nombre: "Proveedor", numero_factura: id, tipo_documento: "factura_completa" as const,
  categoria: "material", base_imponible: base, cuota_iva: Math.round(base * 21) / 100, recargo_eq: 0, retencion_irpf: 0,
  total: Math.round(base * 121) / 100, deducible_pct: 100, iva_deducible: true, afecto_actividad: true, tipo_retencion: "ninguna" as const,
  es_bien_inversion: false, ivas: [], archivo_path: null, ...extra,
});

const datos: DatosFiscales = {
  facturas: [
    { id: "f1", numero: "F1", fecha: "2026-02-10", tipo: "factura", receptor_nif: "B22222222", receptor_nombre: "Cliente grande", lineas: [linea(3000)], hash: null },
    { id: "f2", numero: "F2", fecha: "2026-03-01", tipo: "factura", receptor_nif: "B33333333", receptor_nombre: "Cliente UE", lineas: [linea(5000, "intracomunitaria_roi")], hash: null },
  ],
  gastos: [
    gasto("g1", "2026-01-15", 200),
    gasto("g2", "2026-02-20", 4000, { tipo_retencion: "alquiler", proveedor_nif: "B44444444", proveedor_nombre: "Casero" }),
  ],
  bienes: [],
  cuotas: [],
} as unknown as DatosFiscales;

describe("Panel y Fiscal cuadran al céntimo (mismo motor)", () => {
  const perfil = { autonomo: true, directaSimplificada: true, dificilJustificacion: true, cuotaMensualReta: 0 };
  it("el IVA del trimestre del panel es el resultado del 303 de /fiscal", () => {
    const fiscal = calcularFiscal(datos, perfil, 2026, 1);
    expect(resumenPanelFiscal(datos, 2026, 1).iva303).toBe(fiscal.modelo303.resultado);
  });
  it("las alertas 347 del panel son las de /fiscal: sin entregas intracomunitarias (349) ni alquileres (180)", () => {
    const { alertas347 } = resumenPanelFiscal(datos, 2026, 1);
    const nifs = alertas347.map((a) => a.nif);
    expect(nifs).toContain("B22222222");          // 3.630 € IVA incl. − retención no cuenta: supera el umbral
    expect(nifs).not.toContain("B33333333");      // entrega intracomunitaria → 349, no 347
    expect(nifs).not.toContain("B44444444");      // alquiler con retención → 180, no 347
    const fiscal = calcularFiscal(datos, perfil, 2026, 1).modelo347;
    expect(alertas347.length).toBe(fiscal.declarables.length + fiscal.sinNif.length + fiscal.alertas.length);
  });
});
