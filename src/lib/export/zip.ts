/**
 * Paquete para la gestoría (ZIP con jszip):
 *   /Facturas_Emitidas_PDF/<nº factura>.pdf
 *   /Gastos_PDF/AAAA-MM-DD_Proveedor_Importe.pdf
 *   /Libros_Registro_AEAT.xlsx
 *   /LEEME.txt  (resumen y lista de documentos que no estaban disponibles)
 * Tolera archivos ausentes: si `leer()` devuelve null o falla, se omite y se anota en LEEME.txt.
 */
import { nombreArchivoSeguro, r2 } from "@/lib/utils";
import type { LibrosRegistro } from "./libros";
import { generarXlsx, type MetaLibros } from "./xlsx";

export type ContenidoArchivo = Blob | ArrayBuffer | Uint8Array;

export interface ArchivoFactura {
  numero: string;
  fecha: string;
  cliente?: string | null;
  /** Devuelve el PDF o null si no existe. */
  leer: () => Promise<ContenidoArchivo | null>;
}

export interface ArchivoGasto {
  fecha: string;
  proveedor?: string | null;
  total: number;
  /** Extensión del original (pdf, jpg, png…). Por defecto «pdf». */
  extension?: string;
  leer: () => Promise<ContenidoArchivo | null>;
}

export interface OpcionesPaquete extends MetaLibros {
  libros: LibrosRegistro;
  facturas: ArchivoFactura[];
  gastos: ArchivoGasto[];
  onProgreso?: (hecho: number, total: number) => void;
}

export interface ResultadoPaquete {
  blob: Blob;
  nombre: string;
  facturasIncluidas: number;
  gastosIncluidos: number;
  /** Descripción de cada documento que no se pudo incluir. */
  omitidos: string[];
}

export const CARPETA_FACTURAS = "Facturas_Emitidas_PDF";
export const CARPETA_GASTOS = "Gastos_PDF";
export const ARCHIVO_LIBROS = "Libros_Registro_AEAT.xlsx";

/* ------------------------------ Nombres ------------------------------ */

function extensionSegura(ext: string | undefined): string {
  const e = (ext ?? "pdf").replace(/^\./, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return e || "pdf";
}

/** `AAAA-MM-DD_Proveedor_Importe.ext` · p. ej. `2026-03-09_Papeleria_Lopez_121.00.pdf`. */
export function nombreGasto(g: Pick<ArchivoGasto, "fecha" | "proveedor" | "total" | "extension">): string {
  const proveedor = nombreArchivoSeguro(g.proveedor ?? "") || "Sin_proveedor";
  const importe = r2(Math.abs(g.total)).toFixed(2);
  const signo = g.total < 0 ? "-" : "";
  return `${g.fecha.slice(0, 10)}_${proveedor}_${signo}${importe}.${extensionSegura(g.extension)}`;
}

export function nombreFactura(f: Pick<ArchivoFactura, "numero">): string {
  return `${nombreArchivoSeguro(f.numero) || "factura"}.pdf`;
}

/** Evita colisiones: `a.pdf`, `a_2.pdf`, `a_3.pdf`… */
export function nombreUnico(usados: Set<string>, nombre: string): string {
  const clave = (n: string) => n.toLowerCase();
  if (!usados.has(clave(nombre))) {
    usados.add(clave(nombre));
    return nombre;
  }
  const punto = nombre.lastIndexOf(".");
  const base = punto > 0 ? nombre.slice(0, punto) : nombre;
  const ext = punto > 0 ? nombre.slice(punto) : "";
  for (let i = 2; ; i++) {
    const candidato = `${base}_${i}${ext}`;
    if (!usados.has(clave(candidato))) {
      usados.add(clave(candidato));
      return candidato;
    }
  }
}

/* ------------------------------ Generación ------------------------------ */

/** Ejecuta `tarea` sobre todos los elementos con un máximo de `limite` en paralelo. */
async function enParalelo<T>(items: T[], limite: number, tarea: (item: T) => Promise<void>): Promise<void> {
  let siguiente = 0;
  const trabajadores = Array.from({ length: Math.min(limite, items.length) }, async () => {
    while (siguiente < items.length) {
      const i = siguiente++;
      await tarea(items[i]!);
    }
  });
  await Promise.all(trabajadores);
}

async function leerSeguro(leer: () => Promise<ContenidoArchivo | null>): Promise<ContenidoArchivo | null> {
  try {
    const c = await leer();
    if (!c) return null;
    const tam = c instanceof Blob ? c.size : c.byteLength;
    return tam > 0 ? c : null;
  } catch {
    return null;
  }
}

export async function generarPaqueteGestoria(op: OpcionesPaquete): Promise<ResultadoPaquete> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const carpetaFacturas = zip.folder(CARPETA_FACTURAS)!;
  const carpetaGastos = zip.folder(CARPETA_GASTOS)!;

  const omitidos: string[] = [];
  const total = op.facturas.length + op.gastos.length;
  let hecho = 0;
  const avance = () => op.onProgreso?.(++hecho, total);

  // Los nombres se fijan antes de descargar para que el resultado sea determinista.
  const usadosF = new Set<string>();
  const usadosG = new Set<string>();
  const tareasF = op.facturas.map((f) => ({ f, nombre: nombreUnico(usadosF, nombreFactura(f)) }));
  const tareasG = op.gastos.map((g) => ({ g, nombre: nombreUnico(usadosG, nombreGasto(g)) }));
  let facturasIncluidas = 0;
  let gastosIncluidos = 0;

  await enParalelo(tareasF, 4, async ({ f, nombre }) => {
    const c = await leerSeguro(f.leer);
    if (c) {
      carpetaFacturas.file(nombre, c);
      facturasIncluidas++;
    } else {
      omitidos.push(`Factura ${f.numero}${f.cliente ? ` (${f.cliente})` : ""}: PDF no disponible`);
    }
    avance();
  });
  await enParalelo(tareasG, 4, async ({ g, nombre }) => {
    const c = await leerSeguro(g.leer);
    if (c) {
      carpetaGastos.file(nombre, c);
      gastosIncluidos++;
    } else {
      omitidos.push(`Gasto ${g.fecha.slice(0, 10)} ${g.proveedor ?? "(sin proveedor)"} ${r2(g.total).toFixed(2)} €: sin archivo adjunto`);
    }
    avance();
  });
  omitidos.sort((a, b) => a.localeCompare(b, "es"));

  zip.file(ARCHIVO_LIBROS, await generarXlsx(op.libros, op));

  const periodo = op.periodo ?? `Año ${op.anio}`;
  const leeme = [
    `Paquete para la gestoría · ${periodo}${op.empresa ? ` · ${op.empresa}` : ""}`,
    "",
    `Libros registro: ${ARCHIVO_LIBROS} (hojas Expedidas, Recibidas y Bienes de inversión)`,
    `Facturas emitidas en PDF: ${facturasIncluidas} de ${op.facturas.length} (carpeta ${CARPETA_FACTURAS})`,
    `Gastos con archivo: ${gastosIncluidos} de ${op.gastos.length} (carpeta ${CARPETA_GASTOS}, nombre AAAA-MM-DD_Proveedor_Importe)`,
    ...(omitidos.length > 0 ? ["", "No incluidos:", ...omitidos.map((o) => `  - ${o}`)] : []),
    "",
  ].join("\r\n");
  zip.file("LEEME.txt", leeme);

  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const nombre = `Paquete_gestoria_${nombreArchivoSeguro(periodo) || op.anio}.zip`;
  return { blob, nombre, facturasIncluidas, gastosIncluidos, omitidos };
}
