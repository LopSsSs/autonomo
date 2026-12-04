/**
 * Libros registro en Excel (.xlsx) con exceljs. La librería se carga bajo demanda: pesa mucho y
 * solo hace falta al pulsar «Exportar».
 */
import type { Workbook, Worksheet } from "exceljs";
import { COLUMNAS_BIENES, COLUMNAS_EXPEDIDAS, COLUMNAS_RECIBIDAS, totalesLibro, type Columna, type LibrosRegistro, type TipoColumna } from "./libros";

export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const FORMATO: Record<TipoColumna, string> = {
  texto: "@",
  fecha: "dd/mm/yyyy",
  importe: "#,##0.00",
  porcentaje: "0.##",
  entero: "0",
};

/** Fecha ISO → Date en UTC (Excel guarda días sin zona horaria). */
function aFecha(iso: string): Date | null {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)) : null;
}

function hoja<T extends object>(wb: Workbook, nombre: string, titulo: string, columnas: Columna<T>[], filas: T[]): Worksheet {
  const ws = wb.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 3 }] });
  ws.columns = columnas.map((c) => ({ key: c.clave, width: c.ancho }));

  ws.mergeCells(1, 1, 1, columnas.length);
  const t = ws.getCell(1, 1);
  t.value = titulo;
  t.font = { bold: true, size: 14 };

  const cab = ws.getRow(3);
  columnas.forEach((c, i) => {
    const celda = cab.getCell(i + 1);
    celda.value = c.titulo;
    celda.font = { bold: true, color: { argb: "FFFFFFFF" } };
    celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
    celda.alignment = { vertical: "middle", horizontal: c.tipo === "texto" || c.tipo === "fecha" ? "left" : "right", wrapText: true };
  });
  cab.height = 30;

  filas.forEach((f, r) => {
    const fila = ws.getRow(4 + r);
    columnas.forEach((c, i) => {
      const v = (f as Record<string, unknown>)[c.clave];
      const celda = fila.getCell(i + 1);
      if (c.tipo === "fecha") celda.value = aFecha(String(v ?? ""));
      else if (c.tipo === "texto") celda.value = String(v ?? "");
      else celda.value = Number(v) || 0;
      celda.numFmt = FORMATO[c.tipo];
    });
  });

  // Fila de totales con fórmulas SUM (Excel las recalcula) y el valor calculado como resultado en caché.
  if (filas.length > 0 && columnas.some((c) => c.sumar)) {
    const totales = totalesLibro(columnas, filas);
    const rTot = ws.getRow(4 + filas.length + 1);
    const primera = 4;
    const ultima = 3 + filas.length;
    columnas.forEach((c, i) => {
      const celda = rTot.getCell(i + 1);
      celda.font = { bold: true };
      celda.border = { top: { style: "thin" } };
      if (i === 0) celda.value = "TOTAL";
      if (c.sumar) {
        const letra = ws.getColumn(i + 1).letter;
        celda.value = { formula: `SUM(${letra}${primera}:${letra}${ultima})`, result: totales[c.clave] ?? 0 };
        celda.numFmt = FORMATO.importe;
      }
    });
  }

  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: columnas.length } };
  return ws;
}

export interface MetaLibros {
  anio: number;
  /** Etiqueta del periodo: «Año 2026» o «2T 2026». */
  periodo?: string;
  empresa?: string;
}

/** Genera el libro Excel con tres hojas: Expedidas, Recibidas y Bienes de inversión. */
export async function generarXlsx(libros: LibrosRegistro, meta: MetaLibros): Promise<Uint8Array> {
  const mod = await import("exceljs");
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Autónomo";
  wb.created = new Date();

  const periodo = meta.periodo ?? `Año ${meta.anio}`;
  const quien = meta.empresa ? ` · ${meta.empresa}` : "";
  hoja(wb, "Expedidas", `Libro registro de facturas expedidas · ${periodo}${quien}`, COLUMNAS_EXPEDIDAS, libros.expedidas);
  hoja(wb, "Recibidas", `Libro registro de facturas recibidas · ${periodo}${quien}`, COLUMNAS_RECIBIDAS, libros.recibidas);
  hoja(wb, "Bienes de inversión", `Libro de bienes de inversión · Ejercicio ${meta.anio}${quien}`, COLUMNAS_BIENES, libros.bienes);

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

export function blobXlsx(datos: Uint8Array): Blob {
  return new Blob([datos as BlobPart], { type: MIME_XLSX });
}
