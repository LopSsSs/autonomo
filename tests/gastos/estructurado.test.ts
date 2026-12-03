import { describe, expect, it } from "vitest";
import {
  ESQUEMA_GASTO, fusionarEstructurado, parseoVacio, salidaATicket, validarSalidaClaude,
} from "@/lib/scanner/estructurado";

const NIF_EMPRESA = "12345678Z";

const salida = {
  proveedor: "  Papelería Central S.L. ",
  nif_proveedor: "A-58.818.501",
  nif_receptor: "12345678-Z",
  fecha: "2026-11-20",
  numero_factura: "F-2026-001",
  desglose_iva: [
    { iva_pct: 21, base: 100, cuota: 21 },
    { iva_pct: 10, base: 40, cuota: 4 },
  ],
  retencion_irpf: null,
  retencion_pct: null,
  total: 165,
  categoria: "material_oficina",
  metodo_pago: "tarjeta",
  es_factura_completa: true,
  confianza: 0.93,
  avisos: [],
};

describe("esquema para la API", () => {
  it("es estricto: todas las propiedades obligatorias y sin extras", () => {
    expect(ESQUEMA_GASTO.additionalProperties).toBe(false);
    expect([...ESQUEMA_GASTO.required].sort()).toEqual(Object.keys(ESQUEMA_GASTO.properties).sort());
  });
});

describe("validarSalidaClaude", () => {
  it("acepta una salida correcta y rechaza una categoría inventada", () => {
    expect(validarSalidaClaude(salida)).not.toBeNull();
    expect(validarSalidaClaude({ ...salida, categoria: "yates" })).toBeNull();
    expect(validarSalidaClaude(null)).toBeNull();
    expect(validarSalidaClaude({ ...salida, total: "165" })).toBeNull();
  });
});

describe("salidaATicket", () => {
  it("normaliza NIF, suma el desglose y elige el tipo principal por base", () => {
    const t = salidaATicket(validarSalidaClaude(salida)!);
    expect(t.proveedor).toBe("Papelería Central S.L.");
    expect(t.nif_proveedor).toBe("A58818501");
    expect(t.nif_receptor).toBe("12345678Z");
    expect(t.base_imponible).toBe(140);
    expect(t.cuota_iva).toBe(25);
    expect(t.tipo_iva).toBe(21);
  });
  it("descarta tipos de IVA que no existen y fechas mal formadas", () => {
    const t = salidaATicket(validarSalidaClaude({ ...salida, fecha: "20/11/2026", desglose_iva: [{ iva_pct: 7, base: 10, cuota: 0.7 }] })!);
    expect(t.fecha).toBeNull();
    expect(t.desglose_iva).toEqual([]);
    expect(t.tipo_iva).toBeNull();
  });
});

describe("fusionarEstructurado", () => {
  it("factura completa solo si el NIF receptor coincide con el de la empresa", () => {
    const est = salidaATicket(validarSalidaClaude(salida)!);
    const ok = fusionarEstructurado(parseoVacio(NIF_EMPRESA), est, NIF_EMPRESA);
    expect(ok.tipo_documento).toBe("factura_completa");
    expect(ok.nif_receptor_presente).toBe(true);
    expect(ok.total).toBe(165);
    expect(ok.nif_proveedor_valido).toBe(true);

    const otro = fusionarEstructurado(parseoVacio("B12345674"), est, "B12345674");
    expect(otro.tipo_documento).toBe("ticket_simplificado");
    expect(otro.nif_receptor_presente).toBe(false);
  });
  it("un ticket sin receptor queda como ticket simplificado", () => {
    const est = salidaATicket(validarSalidaClaude({ ...salida, nif_receptor: null, es_factura_completa: false })!);
    const t = fusionarEstructurado(parseoVacio(NIF_EMPRESA), est, NIF_EMPRESA);
    expect(t.tipo_documento).toBe("ticket_simplificado");
  });
  it("deduce el tipo de retención y avisa de NIF inválido", () => {
    const est = salidaATicket(validarSalidaClaude({ ...salida, nif_proveedor: "A58818502", retencion_irpf: 15, retencion_pct: 15, categoria: "alquiler" })!);
    const t = fusionarEstructurado(parseoVacio(NIF_EMPRESA), est, NIF_EMPRESA);
    expect(t.tipo_retencion).toBe("alquiler");
    expect(t.nif_proveedor_valido).toBe(false);
    expect(t.avisos.some((a) => a.includes("dígito de control"))).toBe(true);
  });
});
