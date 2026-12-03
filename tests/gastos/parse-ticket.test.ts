import { describe, expect, it } from "vitest";
import {
  fechasEnTexto, norm, parseImporte, parseTicket, sugerirCategoria, validarNif,
} from "@/lib/scanner/parse-ticket";

const HOY = new Date("2026-12-02T12:00:00Z");
const NIF_EMPRESA = "12345678Z";

describe("validarNif", () => {
  it("valida DNI con letra de control", () => {
    expect(validarNif("12345678Z")).toEqual({ valido: true, tipo: "DNI" });
    expect(validarNif("12345678A").valido).toBe(false);
    expect(validarNif("12.345.678-Z").valido).toBe(true);
  });
  it("valida NIE (X, Y, Z)", () => {
    expect(validarNif("X1234567L")).toEqual({ valido: true, tipo: "NIE" });
    expect(validarNif("X1234567A").valido).toBe(false);
  });
  it("valida CIF con dígito o letra de control", () => {
    expect(validarNif("A58818501")).toEqual({ valido: true, tipo: "CIF" }); // control numérico
    expect(validarNif("Q2826000H")).toEqual({ valido: true, tipo: "CIF" }); // control alfabético
    expect(validarNif("A58818502").valido).toBe(false);
    expect(validarNif("Q2826000A").valido).toBe(false);
  });
  it("rechaza formatos que no son NIF", () => {
    expect(validarNif("123").valido).toBe(false);
    expect(validarNif("").valido).toBe(false);
    expect(validarNif("ABCDEFGHI").valido).toBe(false);
  });
});

describe("parseImporte", () => {
  it("entiende formatos español e inglés", () => {
    expect(parseImporte("1.234,56")).toBe(1234.56);
    expect(parseImporte("1234,56")).toBe(1234.56);
    expect(parseImporte("12,5")).toBe(12.5);
    expect(parseImporte("12.50")).toBe(12.5);
    expect(parseImporte("1,234.56")).toBe(1234.56);
    expect(parseImporte("1.234")).toBe(1234);
    expect(parseImporte("-150,00 €")).toBe(-150);
    expect(parseImporte("abc")).toBeNull();
  });
});

describe("fechasEnTexto", () => {
  it("dd/mm/aaaa, dd-mm-aa y dd.mm.aaaa", () => {
    expect(fechasEnTexto("fecha 02/12/2026")).toEqual(["2026-12-02"]);
    expect(fechasEnTexto("02-12-26")).toEqual(["2026-12-02"]);
    expect(fechasEnTexto("2.12.2026")).toEqual(["2026-12-02"]);
  });
  it("fechas con mes en letra", () => {
    expect(fechasEnTexto(norm("2 dic 2026"))).toEqual(["2026-12-02"]);
    expect(fechasEnTexto(norm("2 de diciembre de 2026"))).toEqual(["2026-12-02"]);
    expect(fechasEnTexto(norm("15-ene-26"))).toEqual(["2026-01-15"]);
    expect(fechasEnTexto(norm("3 de septiembre 2025"))).toEqual(["2025-09-03"]);
  });
  it("formato ISO y descarte de fechas imposibles", () => {
    expect(fechasEnTexto("2026-12-02")).toEqual(["2026-12-02"]);
    expect(fechasEnTexto("31/02/2026")).toEqual([]);
    expect(fechasEnTexto("45/13/2026")).toEqual([]);
  });
});

describe("sugerirCategoria", () => {
  it("clasifica por palabras clave", () => {
    expect(sugerirCategoria("REPSOL ESTACION DE SERVICIO gasoleo 40 L")).toBe("combustible");
    expect(sugerirCategoria("Restaurante La Plaza menú del día")).toBe("comidas");
    expect(sugerirCategoria("Licencia anual software Adobe")).toBe("software");
    expect(sugerirCategoria("Honorarios asesoría fiscal")).toBe("servicios_profesionales");
    expect(sugerirCategoria("Compra de portátil y monitor")).toBe("equipos");
    expect(sugerirCategoria("texto sin pistas")).toBe("otros");
  });
});

const TICKET_GASOLINERA = `
REPSOL ESTACION DE SERVICIO S.L.
NIF: A58818501
C/ Mayor 5, Madrid
TICKET Nº: 004512
FECHA: 02/12/2026  10:35
GASOLEO A  40,00 L
IVA   BASE   CUOTA
21%   41,32   8,68
TOTAL  50,00 EUR
PAGO CON TARJETA VISA
`;

const FACTURA_COMPLETA = `
Consultoría Pérez y Asociados, S.L.
CIF Q2826000H
FACTURA
Nº Factura: 2026/0187
Fecha: 15/11/2026
Cliente: Juan García López
NIF cliente: 12345678Z
Honorarios servicios profesionales noviembre
Base imponible 1.000,00
IVA 21%  210,00
Retención IRPF 15%  -150,00
TOTAL FACTURA 1.210,00
TOTAL A PAGAR 1.060,00
Forma de pago: transferencia
`;

const TICKET_SUPERMERCADO = `
SUPERMERCADOS EL ARCO S.A.
NIF A58818501
Fecha 2 dic 2026
Pan y leche
TOTAL (€) 25,40
IVA  BASE IMP.  CUOTA
4%   5,77   0,23
10%  10,00   1,00
21%  7,09   1,49
PAGO EN EFECTIVO
Entregado 30,00  Cambio 4,60
`;

describe("parseTicket · ticket simplificado", () => {
  const r = parseTicket(TICKET_GASOLINERA, { nifEmpresa: NIF_EMPRESA, hoy: HOY });
  it("extrae proveedor, NIF, fecha y número", () => {
    expect(r.proveedor).toMatch(/REPSOL/);
    expect(r.nif_proveedor).toBe("A58818501");
    expect(r.nif_proveedor_valido).toBe(true);
    expect(r.fecha).toBe("2026-12-02");
    expect(r.numero_factura).toBe("004512");
  });
  it("extrae importes y desglose de IVA", () => {
    expect(r.total).toBe(50);
    expect(r.base_imponible).toBe(41.32);
    expect(r.cuota_iva).toBe(8.68);
    expect(r.tipo_iva).toBe(21);
    expect(r.desglose_iva).toEqual([{ iva_pct: 21, base: 41.32, cuota: 8.68 }]);
  });
  it("clasifica como ticket simplificado, tarjeta y combustible", () => {
    expect(r.tipo_documento).toBe("ticket_simplificado");
    expect(r.nif_receptor_presente).toBe(false);
    expect(r.metodo_pago).toBe("tarjeta");
    expect(r.categoria).toBe("combustible");
    expect(r.retencion_irpf).toBeNull();
  });
});

describe("parseTicket · factura completa con retención", () => {
  const r = parseTicket(FACTURA_COMPLETA, { nifEmpresa: NIF_EMPRESA, hoy: HOY });
  it("detecta el NIF del proveedor (no el del cliente)", () => {
    expect(r.nif_proveedor).toBe("Q2826000H");
    expect(r.nif_proveedor_valido).toBe(true);
    expect(r.proveedor).toMatch(/Consultor/);
  });
  it("es factura completa porque aparece el NIF del autónomo", () => {
    expect(r.tipo_documento).toBe("factura_completa");
    expect(r.nif_receptor_presente).toBe(true);
  });
  it("importes: total bruto, IVA y retención", () => {
    expect(r.numero_factura).toBe("2026/0187");
    expect(r.fecha).toBe("2026-11-15");
    expect(r.base_imponible).toBe(1000);
    expect(r.cuota_iva).toBe(210);
    expect(r.tipo_iva).toBe(21);
    expect(r.total).toBe(1210);
    expect(r.retencion_irpf).toBe(150);
    expect(r.retencion_pct).toBe(15);
    expect(r.tipo_retencion).toBe("profesional");
    expect(r.categoria).toBe("servicios_profesionales");
    expect(r.metodo_pago).toBe("transferencia");
  });
  it("sin NIF de empresa, 'factura' + datos de cliente sigue siendo factura completa", () => {
    const x = parseTicket(FACTURA_COMPLETA, { hoy: HOY });
    expect(x.tipo_documento).toBe("factura_completa");
  });
});

describe("parseTicket · varios tipos de IVA", () => {
  const r = parseTicket(TICKET_SUPERMERCADO, { nifEmpresa: NIF_EMPRESA, hoy: HOY });
  it("devuelve el desglose por tipos", () => {
    expect(r.desglose_iva).toEqual([
      { iva_pct: 4, base: 5.77, cuota: 0.23 },
      { iva_pct: 10, base: 10, cuota: 1 },
      { iva_pct: 21, base: 7.09, cuota: 1.49 },
    ]);
    expect(r.base_imponible).toBe(22.86);
    expect(r.cuota_iva).toBe(2.72);
    expect(r.total).toBe(25.4);
    expect(r.tipo_iva).toBe(10); // el de mayor base
  });
  it("método de pago y fecha con mes en letra", () => {
    expect(r.fecha).toBe("2026-12-02");
    expect(r.metodo_pago).toBe("efectivo");
    expect(r.tipo_documento).toBe("ticket_simplificado");
  });
});

describe("parseTicket · casos límite", () => {
  it("texto vacío no revienta y avisa", () => {
    const r = parseTicket("", { hoy: HOY });
    expect(r.total).toBeNull();
    expect(r.fecha).toBeNull();
    expect(r.tipo_documento).toBe("ticket_simplificado");
    expect(r.avisos.length).toBeGreaterThan(0);
    expect(r.confianza).toBeLessThan(0.3);
  });
  it("NIF con dígito de control incorrecto: se extrae pero se marca no válido", () => {
    const r = parseTicket("BAR PEPE\nNIF: 12345678A\nTOTAL 10,00", { hoy: HOY });
    expect(r.nif_proveedor).toBe("12345678A");
    expect(r.nif_proveedor_valido).toBe(false);
    expect(r.avisos.some((a) => a.includes("dígito de control"))).toBe(true);
  });
  it("calcula base y cuota cuando solo hay 'IVA 21%' y total", () => {
    const r = parseTicket("TIENDA X\nFecha 01/12/2026\nIVA 21% incluido\nTOTAL 121,00", { hoy: HOY });
    expect(r.base_imponible).toBe(100);
    expect(r.cuota_iva).toBe(21);
    expect(r.avisos.some((a) => a.includes("calculado"))).toBe(true);
  });
  it("ignora fechas de vencimiento", () => {
    const r = parseTicket("ACME S.L.\nFecha: 10/11/2026\nVencimiento: 10/12/2026\nTOTAL 10,00", { hoy: HOY });
    expect(r.fecha).toBe("2026-11-10");
  });
  it("no confunde 'Nº cliente' con un bloque de cliente", () => {
    const r = parseTicket("TIENDA Y S.L.\nFACTURA SIMPLIFICADA\nNº cliente: 123456\nTOTAL 5,00", { nifEmpresa: NIF_EMPRESA, hoy: HOY });
    expect(r.tipo_documento).toBe("ticket_simplificado");
  });
  it("alquiler con retención → tipo alquiler (modelo 115)", () => {
    const txt = "INMOBILIARIA LOPEZ S.L.\nNIF A58818501\nFactura 55/2026\nFecha 01/12/2026\nAlquiler local diciembre\nBase imponible 500,00\nIVA 21% 105,00\nRetención IRPF 19% 95,00\nTotal factura 605,00";
    const r = parseTicket(txt, { nifEmpresa: NIF_EMPRESA, hoy: HOY });
    expect(r.categoria).toBe("alquiler");
    expect(r.retencion_irpf).toBe(95);
    expect(r.tipo_retencion).toBe("alquiler");
    expect(r.total).toBe(605);
  });
});
