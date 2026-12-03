/**
 * CSV compatible con Excel en configuración regional española: separador `;`, coma decimal,
 * fechas DD/MM/AAAA, saltos de línea CRLF y UTF-8 con BOM (para que respete tildes y la «ñ»).
 */
import type { Columna } from "./libros";

export const BOM = "﻿";
export const SEPARADOR = ";";

/** 1234.5 → "1234,50" (sin separador de miles para no romper la columna). */
export function numeroCsv(n: number, decimales = 2): string {
  const v = Number.isFinite(n) ? n : 0;
  const t = v.toFixed(decimales).replace(".", ",");
  return t === "-0,00" ? "0,00" : t;
}

/** "2026-03-09" → "09/03/2026". */
export function fechaCsv(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/**
 * Escapa una celda de texto: comillas dobles si lleva `;`, comillas o saltos de línea, y neutraliza
 * las «fórmulas» (=, +, -, @) anteponiendo un apóstrofo para evitar inyección en Excel.
 */
export function celdaCsv(valor: string): string {
  let t = valor ?? "";
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

function formatear<T extends object>(c: Columna<T>, fila: T): string {
  const v = (fila as Record<string, unknown>)[c.clave];
  switch (c.tipo) {
    case "importe":
      return numeroCsv(Number(v));
    case "porcentaje":
      return numeroCsv(Number(v), Number.isInteger(Number(v)) ? 0 : 2);
    case "entero":
      return String(Math.round(Number(v) || 0));
    case "fecha":
      return fechaCsv(String(v ?? ""));
    default:
      return celdaCsv(String(v ?? ""));
  }
}

/** Serializa un libro a CSV (incluye BOM y cabecera). Sin fila de totales para no romper importaciones. */
export function aCsv<T extends object>(columnas: Columna<T>[], filas: T[]): string {
  const cabecera = columnas.map((c) => celdaCsv(c.titulo)).join(SEPARADOR);
  const cuerpo = filas.map((f) => columnas.map((c) => formatear(c, f)).join(SEPARADOR));
  return BOM + [cabecera, ...cuerpo].join("\r\n") + "\r\n";
}

export function blobCsv(csv: string): Blob {
  return new Blob([csv], { type: "text/csv;charset=utf-8" });
}
