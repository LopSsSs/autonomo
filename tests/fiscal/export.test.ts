import { describe, expect, it } from "vitest";
import {
  aCsv,
  BOM,
  celdaCsv,
  COLUMNAS_EXPEDIDAS,
  COLUMNAS_RECIBIDAS,
  construirLibros,
  generarPaqueteGestoria,
  generarXlsx,
  libroBienes,
  libroExpedidas,
  libroRecibidas,
  nombreGasto,
  nombreUnico,
  numeroCsv,
  totalesLibro,
  type BienLibro,
} from "@/lib/export";
import { factura, gasto, linea } from "./helpers";

const bien: BienLibro = {
  id: "b1",
  descripcion: "Portátil",
  fechaAdquisicion: "2026-04-15",
  valorAdquisicion: 6000,
  valorResidual: 0,
  vidaUtilAnios: 5,
  ivaSoportado: 1260,
  nifProveedor: "A87654321",
  numeroFactura: "P-1",
};

describe("libro de expedidas", () => {
  it("una fila por factura y tipo de IVA; rectificativa = R1; ordenado por fecha", () => {
    const f2 = factura("2026-02-10", [linea(1000, 21), linea(500, 10)], { numero: "F-2026-0002" });
    const f1 = factura("2026-01-05", [linea(100, 21, { irpf_pct: 15, retencion: 15 })], { numero: "F-2026-0001" });
    const r = factura("2026-03-01", [linea(-100, 21)], { numero: "R-2026-0001", tipo: "rectificativa" });
    const filas = libroExpedidas([f2, r, f1], 2026);
    expect(filas.map((f) => [f.numero, f.tipoIva, f.tipoFactura])).toEqual([
      ["F-2026-0001", 21, "F1"],
      ["F-2026-0002", 21, "F1"],
      ["F-2026-0002", 10, "F1"],
      ["R-2026-0001", 21, "R1"],
    ]);
    expect(filas[0]).toMatchObject({ base: 100, cuotaIva: 21, retencion: 15, total: 106 });
    expect(filas[3]).toMatchObject({ base: -100, cuotaIva: -21, total: -121 });
  });

  it("agrupa operaciones exentas y filtra por año y trimestre", () => {
    const f = factura("2026-05-01", [linea(200, 0, { tipo_operacion: "exento" }), linea(50, 0, { exento: true })]);
    const otroAnio = factura("2025-05-01", [linea(999)]);
    const filas = libroExpedidas([f, otroAnio], 2026, 2);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ operacion: "Exenta", tipoIva: 0, base: 250, cuotaIva: 0 });
    expect(libroExpedidas([f], 2026, 1)).toHaveLength(0);
  });

  it("el recargo de equivalencia aparece en su columna y en el total", () => {
    const f = factura("2026-03-01", [linea(1000, 21, { recargo_eq_pct: 5.2, cuota_recargo: 52 })]);
    expect(libroExpedidas([f], 2026)[0]).toMatchObject({ recargo: 52, total: 1262 });
  });

  it("conserva la huella Veri*factu", () => {
    const f = { ...factura("2026-03-01", [linea(10)]), hash: "ABC123" };
    expect(libroExpedidas([f], 2026)[0]!.huella).toBe("ABC123");
  });

  it("totales: suma en céntimos exactos", () => {
    const f = factura("2026-01-05", [linea(0.1, 21, { cuota_iva: 0.02 }), linea(0.2, 21, { cuota_iva: 0.04 })]);
    const t = totalesLibro(COLUMNAS_EXPEDIDAS, libroExpedidas([f], 2026));
    expect(t.base).toBe(0.3);
    expect(t.cuotaIva).toBe(0.06);
  });
});

describe("libro de recibidas", () => {
  it("IVA deducible: factura completa sí, ticket no, afección parcial prorratea", () => {
    const filas = libroRecibidas(
      [
        gasto("2026-01-10", 100, 21),
        gasto("2026-01-11", 100, 21, { tipo_documento: "ticket_simplificado", iva_deducible: false }),
        gasto("2026-01-12", 200, 21, { deducible_pct: 50 }),
      ],
      2026,
    );
    expect(filas.map((f) => f.cuotaDeducible)).toEqual([21, 0, 21]);
    expect(filas[1]!.tipoDocumento).toBe("Ticket simplificado");
  });

  it("varios tipos de IVA en un mismo gasto: recargo y retención solo en la primera fila", () => {
    const g = gasto("2026-02-01", 150, 21, {
      ivas: [
        { iva_pct: 21, base: 100, cuota: 21 },
        { iva_pct: 10, base: 50, cuota: 5 },
      ],
      cuota_iva: 26,
      retencion_irpf: 15,
      categoria: "cuota_autonomo",
    });
    const filas = libroRecibidas([g], 2026);
    expect(filas).toHaveLength(2);
    expect(filas.map((f) => f.retencion)).toEqual([15, 0]);
    expect(filas[0]!.categoria).toBe("Cuota autonomo");
    expect(filas.map((f) => f.total)).toEqual([106, 55]);
  });

  it("un gasto sin desglose de IVA genera una fila a tipo 0", () => {
    const g = gasto("2026-02-01", 80, 0, { ivas: [], cuota_iva: 0 });
    expect(libroRecibidas([g], 2026)[0]).toMatchObject({ tipoIva: 0, base: 80, cuotaIva: 0, total: 80 });
  });

  it("totales de recibidas", () => {
    const t = totalesLibro(COLUMNAS_RECIBIDAS, libroRecibidas([gasto("2026-01-10", 100), gasto("2026-02-10", 50)], 2026));
    expect(t.base).toBe(150);
    expect(t.cuotaDeducible).toBe(31.5);
  });
});

describe("libro de bienes de inversión", () => {
  it("amortización del ejercicio, acumulada y valor neto", () => {
    const filas = libroBienes([bien], 2027);
    expect(filas[0]).toMatchObject({
      amortizacionEjercicio: 1200,
      amortizacionAcumulada: 2100,
      valorNeto: 3900,
      coefPct: 20,
      ivaSoportado: 1260,
    });
  });

  it("excluye bienes aún no adquiridos y dados de baja en años anteriores", () => {
    expect(libroBienes([bien], 2025)).toHaveLength(0);
    expect(libroBienes([{ ...bien, fechaBaja: "2027-06-30" }], 2028)).toHaveLength(0);
    expect(libroBienes([{ ...bien, fechaBaja: "2027-06-30" }], 2027)).toHaveLength(1);
  });

  it("construirLibros arma los tres libros", () => {
    const l = construirLibros({ facturas: [factura("2026-01-05", [linea(10)])], gastos: [gasto("2026-01-05", 10)], bienes: [bien] }, 2026);
    expect([l.expedidas.length, l.recibidas.length, l.bienes.length]).toEqual([1, 1, 1]);
  });
});

describe("CSV", () => {
  it("empieza con BOM, usa `;`, coma decimal y fechas DD/MM/AAAA", () => {
    const f = factura("2026-03-09", [linea(1234.5, 21)], { numero: "F-1", receptor_nombre: "Peña; Hijos \"SL\"" });
    const csv = aCsv(COLUMNAS_EXPEDIDAS, libroExpedidas([f], 2026));
    expect(csv.startsWith(BOM)).toBe(true);
    const [cab, fila] = csv.slice(1).split("\r\n");
    expect(cab).toBe("Nº factura;Fecha;Tipo;NIF cliente;Cliente;Tipo de operación;% IVA;Base imponible;Cuota IVA;Recargo equivalencia;Retención IRPF;Total;Huella SHA-256");
    expect(fila).toContain("F-1;09/03/2026;F1;B12345678;\"Peña; Hijos \"\"SL\"\"\";Sujeta y no exenta;21;1234,50;259,25;0,00;0,00;1493,75;");
  });

  it("los 3 bytes del BOM se escriben en UTF-8", async () => {
    const buf = new Uint8Array(await new Blob([aCsv(COLUMNAS_EXPEDIDAS, [])]).arrayBuffer());
    expect([...buf.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("neutraliza fórmulas y formatea importes", () => {
    expect(celdaCsv("=SUMA(A1)")).toBe("'=SUMA(A1)");
    expect(celdaCsv("@cmd")).toBe("'@cmd");
    expect(celdaCsv("normal")).toBe("normal");
    expect(numeroCsv(-0.001)).toBe("0,00");
    expect(numeroCsv(-5.5)).toBe("-5,50");
  });
});

describe("XLSX", () => {
  it("genera un libro con las tres hojas y los totales", async () => {
    const libros = construirLibros(
      { facturas: [factura("2026-01-05", [linea(100)])], gastos: [gasto("2026-01-05", 40)], bienes: [bien] },
      2026,
    );
    const datos = await generarXlsx(libros, { anio: 2026, empresa: "Estudio Demo" });
    expect([...datos.slice(0, 2)]).toEqual([0x50, 0x4b]); // «PK»: es un zip válido

    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(datos as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Expedidas", "Recibidas", "Bienes de inversión"]);
    const ws = wb.getWorksheet("Expedidas")!;
    expect(String(ws.getCell("A1").value)).toContain("Estudio Demo");
    expect(String(ws.getCell("A4").value)).toMatch(/^F-2026-/);
    expect(ws.getCell("H4").value).toBe(100);
    // Fila 5 en blanco y totales en la 6, con fórmula SUM y valor calculado en caché
    expect(ws.getCell("A6").value).toBe("TOTAL");
    expect(ws.getCell("H6").value).toMatchObject({ formula: "SUM(H4:H4)", result: 100 });
  });
});

describe("paquete gestoría (ZIP)", () => {
  const pdf = (txt: string) => new TextEncoder().encode(`%PDF-1.4 ${txt}`);

  it("nombra los gastos AAAA-MM-DD_Proveedor_Importe y evita colisiones", () => {
    expect(nombreGasto({ fecha: "2026-03-09", proveedor: "Papelería López, S.L.", total: 121 })).toBe("2026-03-09_Papeleria_Lopez_S.L._121.00.pdf");
    expect(nombreGasto({ fecha: "2026-03-09", proveedor: null, total: 5.5, extension: ".JPG" })).toBe("2026-03-09_Sin_proveedor_5.50.jpg");
    const usados = new Set<string>();
    expect([nombreUnico(usados, "a.pdf"), nombreUnico(usados, "A.pdf"), nombreUnico(usados, "a.pdf")]).toEqual(["a.pdf", "A_2.pdf", "a_3.pdf"]);
  });

  it("incluye carpetas, libros y LEEME; tolera PDFs ausentes o con error", async () => {
    const libros = construirLibros({ facturas: [factura("2026-01-05", [linea(100)])], gastos: [gasto("2026-01-05", 40)], bienes: [] }, 2026);
    const progreso: number[] = [];
    const r = await generarPaqueteGestoria({
      anio: 2026,
      empresa: "Estudio Demo",
      libros,
      facturas: [
        { numero: "F-2026-0001", fecha: "2026-01-05", cliente: "Cliente SL", leer: async () => pdf("f1") },
        { numero: "F-2026-0002", fecha: "2026-02-05", cliente: "Otro SA", leer: async () => null },
      ],
      gastos: [
        { fecha: "2026-01-05", proveedor: "Proveedor SA", total: 48.4, leer: async () => pdf("g1") },
        { fecha: "2026-01-06", proveedor: "Proveedor SA", total: 10, leer: async () => { throw new Error("404"); } },
        { fecha: "2026-01-07", proveedor: "Vacío", total: 3, leer: async () => new Uint8Array(0) },
      ],
      onProgreso: (h) => progreso.push(h),
    });
    expect(r.facturasIncluidas).toBe(1);
    expect(r.gastosIncluidos).toBe(1);
    expect(r.omitidos).toHaveLength(3);
    expect(progreso.at(-1)).toBe(5);
    expect(r.nombre).toBe("Paquete_gestoria_Ano_2026.zip");

    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await r.blob.arrayBuffer());
    const nombres = Object.keys(zip.files).sort();
    expect(nombres).toContain("Facturas_Emitidas_PDF/F-2026-0001.pdf");
    expect(nombres).toContain("Gastos_PDF/2026-01-05_Proveedor_SA_48.40.pdf");
    expect(nombres).toContain("Libros_Registro_AEAT.xlsx");
    expect(nombres).not.toContain("Facturas_Emitidas_PDF/F-2026-0002.pdf");
    const leeme = await zip.file("LEEME.txt")!.async("string");
    expect(leeme).toContain("Facturas emitidas en PDF: 1 de 2");
    expect(leeme).toContain("F-2026-0002");
  });

  it("sin ningún archivo disponible sigue generando el ZIP con los libros", async () => {
    const r = await generarPaqueteGestoria({
      anio: 2026,
      libros: { expedidas: [], recibidas: [], bienes: [] },
      facturas: [{ numero: "F-1", fecha: "2026-01-01", leer: async () => null }],
      gastos: [],
    });
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await r.blob.arrayBuffer());
    expect(zip.file("Libros_Registro_AEAT.xlsx")).not.toBeNull();
    expect(r.facturasIncluidas).toBe(0);
  });
});
