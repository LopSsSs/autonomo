/**
 * Libros registro (Expedidas, Recibidas y Bienes de inversión). Funciones PURAS: convierten los
 * tipos del motor fiscal en filas planas y describen las columnas; el formato (CSV/XLSX) va aparte.
 */
import {
  amortizacionAcumulada,
  cuotaAmortizacion,
  ivasDeGasto,
  type BienInversion,
  type FacturaEmitida,
  type GastoRecibido,
  type TipoOperacion,
  type Trimestre,
} from "@/lib/fiscal";
import { aCentimos, anioDe, deCentimos, trimestreDe } from "@/lib/fiscal/util";
import { r2 } from "@/lib/utils";

/* ------------------------------ Entradas ------------------------------ */

export interface FacturaLibro extends FacturaEmitida {
  /** Huella SHA-256 (Veri*factu) de la factura. */
  hash?: string | null;
}

export interface BienLibro extends BienInversion {
  ivaSoportado?: number | null;
  nifProveedor?: string | null;
  numeroFactura?: string | null;
}

/* ------------------------------ Filas ------------------------------ */

export interface FilaExpedida {
  numero: string;
  fecha: string;
  tipoFactura: "F1" | "R1";
  nif: string;
  nombre: string;
  operacion: string;
  tipoIva: number;
  base: number;
  cuotaIva: number;
  recargo: number;
  retencion: number;
  /** base + cuota + recargo − retención de este tramo (la suma de los tramos es el total de la factura). */
  total: number;
  huella: string;
}

export interface FilaRecibida {
  fecha: string;
  numero: string;
  nif: string;
  proveedor: string;
  tipoDocumento: string;
  categoria: string;
  operacion: string;
  tipoIva: number;
  base: number;
  cuotaIva: number;
  recargo: number;
  deduciblePct: number;
  cuotaDeducible: number;
  retencion: number;
  total: number;
}

export interface FilaBien {
  descripcion: string;
  fechaAdquisicion: string;
  nifProveedor: string;
  numeroFactura: string;
  valorAdquisicion: number;
  valorResidual: number;
  vidaUtil: number;
  coefPct: number;
  ivaSoportado: number;
  amortizacionEjercicio: number;
  amortizacionAcumulada: number;
  valorNeto: number;
  fechaBaja: string;
}

export interface LibrosRegistro {
  expedidas: FilaExpedida[];
  recibidas: FilaRecibida[];
  bienes: FilaBien[];
}

/* ------------------------------ Columnas ------------------------------ */

export type TipoColumna = "texto" | "fecha" | "importe" | "porcentaje" | "entero";

export interface Columna<T> {
  clave: keyof T & string;
  titulo: string;
  tipo: TipoColumna;
  /** Ancho aproximado en caracteres (XLSX). */
  ancho: number;
  /** Se suma en la fila de totales del XLSX. */
  sumar?: boolean;
}

export const COLUMNAS_EXPEDIDAS: Columna<FilaExpedida>[] = [
  { clave: "numero", titulo: "Nº factura", tipo: "texto", ancho: 16 },
  { clave: "fecha", titulo: "Fecha", tipo: "fecha", ancho: 12 },
  { clave: "tipoFactura", titulo: "Tipo", tipo: "texto", ancho: 7 },
  { clave: "nif", titulo: "NIF cliente", tipo: "texto", ancho: 14 },
  { clave: "nombre", titulo: "Cliente", tipo: "texto", ancho: 30 },
  { clave: "operacion", titulo: "Tipo de operación", tipo: "texto", ancho: 26 },
  { clave: "tipoIva", titulo: "% IVA", tipo: "porcentaje", ancho: 8 },
  { clave: "base", titulo: "Base imponible", tipo: "importe", ancho: 15, sumar: true },
  { clave: "cuotaIva", titulo: "Cuota IVA", tipo: "importe", ancho: 13, sumar: true },
  { clave: "recargo", titulo: "Recargo equivalencia", tipo: "importe", ancho: 13, sumar: true },
  { clave: "retencion", titulo: "Retención IRPF", tipo: "importe", ancho: 13, sumar: true },
  { clave: "total", titulo: "Total", tipo: "importe", ancho: 14, sumar: true },
  { clave: "huella", titulo: "Huella SHA-256", tipo: "texto", ancho: 30 },
];

export const COLUMNAS_RECIBIDAS: Columna<FilaRecibida>[] = [
  { clave: "fecha", titulo: "Fecha", tipo: "fecha", ancho: 12 },
  { clave: "numero", titulo: "Nº factura", tipo: "texto", ancho: 16 },
  { clave: "nif", titulo: "NIF proveedor", tipo: "texto", ancho: 14 },
  { clave: "proveedor", titulo: "Proveedor", tipo: "texto", ancho: 30 },
  { clave: "tipoDocumento", titulo: "Documento", tipo: "texto", ancho: 18 },
  { clave: "categoria", titulo: "Categoría", tipo: "texto", ancho: 16 },
  { clave: "operacion", titulo: "Tipo de operación", tipo: "texto", ancho: 26 },
  { clave: "tipoIva", titulo: "% IVA", tipo: "porcentaje", ancho: 8 },
  { clave: "base", titulo: "Base imponible", tipo: "importe", ancho: 15, sumar: true },
  { clave: "cuotaIva", titulo: "Cuota IVA", tipo: "importe", ancho: 13, sumar: true },
  { clave: "recargo", titulo: "Recargo equivalencia", tipo: "importe", ancho: 13, sumar: true },
  { clave: "deduciblePct", titulo: "% deducible", tipo: "porcentaje", ancho: 11 },
  { clave: "cuotaDeducible", titulo: "IVA deducible", tipo: "importe", ancho: 13, sumar: true },
  { clave: "retencion", titulo: "Retención IRPF", tipo: "importe", ancho: 13, sumar: true },
  { clave: "total", titulo: "Total", tipo: "importe", ancho: 14, sumar: true },
];

export const COLUMNAS_BIENES: Columna<FilaBien>[] = [
  { clave: "descripcion", titulo: "Descripción", tipo: "texto", ancho: 32 },
  { clave: "fechaAdquisicion", titulo: "Fecha adquisición", tipo: "fecha", ancho: 16 },
  { clave: "nifProveedor", titulo: "NIF proveedor", tipo: "texto", ancho: 14 },
  { clave: "numeroFactura", titulo: "Nº factura", tipo: "texto", ancho: 16 },
  { clave: "valorAdquisicion", titulo: "Valor adquisición", tipo: "importe", ancho: 16, sumar: true },
  { clave: "valorResidual", titulo: "Valor residual", tipo: "importe", ancho: 14, sumar: true },
  { clave: "vidaUtil", titulo: "Vida útil (años)", tipo: "entero", ancho: 14 },
  { clave: "coefPct", titulo: "Coef. amortización", tipo: "porcentaje", ancho: 14 },
  { clave: "ivaSoportado", titulo: "IVA soportado", tipo: "importe", ancho: 14, sumar: true },
  { clave: "amortizacionEjercicio", titulo: "Amortización del ejercicio", tipo: "importe", ancho: 16, sumar: true },
  { clave: "amortizacionAcumulada", titulo: "Amortización acumulada", tipo: "importe", ancho: 16, sumar: true },
  { clave: "valorNeto", titulo: "Valor neto contable", tipo: "importe", ancho: 16, sumar: true },
  { clave: "fechaBaja", titulo: "Fecha de baja", tipo: "fecha", ancho: 14 },
];

/* ------------------------------ Etiquetas ------------------------------ */

export const ETIQUETA_OPERACION: Record<TipoOperacion, string> = {
  general: "Sujeta y no exenta",
  exento: "Exenta",
  intracomunitaria_roi: "Entrega intracomunitaria",
  inversion_sujeto_pasivo: "Inversión del sujeto pasivo",
  no_sujeto: "No sujeta",
};

const ETIQUETA_DOCUMENTO: Record<GastoRecibido["tipo_documento"], string> = {
  factura_completa: "Factura completa",
  ticket_simplificado: "Ticket simplificado",
  otro: "Otro documento",
};

/** `cuota_autonomo` → «Cuota autonomo». */
function etiquetaCategoria(c: string): string {
  const t = c.replace(/_/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

/* ------------------------------ Constructores ------------------------------ */

function enPeriodo(fecha: string, anio: number, trimestre?: Trimestre): boolean {
  return anioDe(fecha) === anio && (trimestre === undefined || trimestreDe(fecha) === trimestre);
}

/**
 * Libro registro de facturas EXPEDIDAS: una fila por factura y combinación (tipo de operación, % IVA),
 * ordenado por fecha y número. Las rectificativas (importes negativos) llevan tipo R1.
 */
export function libroExpedidas(facturas: FacturaLibro[], anio: number, trimestre?: Trimestre): FilaExpedida[] {
  const filas: FilaExpedida[] = [];
  const ordenadas = facturas
    .filter((f) => enPeriodo(f.fecha, anio, trimestre))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero, "es", { numeric: true }));

  for (const f of ordenadas) {
    const grupos = new Map<string, { op: TipoOperacion; iva: number; base: number; cuota: number; recargo: number; ret: number }>();
    for (const l of f.lineas) {
      const op: TipoOperacion = l.exento ? "exento" : l.tipo_operacion;
      const iva = op === "general" ? l.iva_pct : 0;
      const clave = `${op}|${iva}`;
      let g = grupos.get(clave);
      if (!g) {
        g = { op, iva, base: 0, cuota: 0, recargo: 0, ret: 0 };
        grupos.set(clave, g);
      }
      g.base += aCentimos(l.base);
      g.cuota += aCentimos(l.cuota_iva);
      g.recargo += aCentimos(l.cuota_recargo);
      g.ret += aCentimos(l.retencion);
    }
    for (const g of grupos.values()) {
      filas.push({
        numero: f.numero,
        fecha: f.fecha.slice(0, 10),
        tipoFactura: f.tipo === "rectificativa" ? "R1" : "F1",
        nif: f.receptor_nif ?? "",
        nombre: f.receptor_nombre ?? "",
        operacion: ETIQUETA_OPERACION[g.op],
        tipoIva: g.iva,
        base: deCentimos(g.base),
        cuotaIva: deCentimos(g.cuota),
        recargo: deCentimos(g.recargo),
        retencion: deCentimos(g.ret),
        total: deCentimos(g.base + g.cuota + g.recargo - g.ret),
        huella: f.hash ?? "",
      });
    }
  }
  return filas;
}

/** IVA deducible de una línea de gasto: solo factura completa con derecho a deducir y afecta a la actividad. */
function ivaDeducibleLinea(g: GastoRecibido, cuota: number): number {
  if (g.tipo_documento !== "factura_completa" || !g.iva_deducible || !g.afecto_actividad) return 0;
  const pct = Math.min(100, Math.max(0, g.deducible_pct));
  return r2((cuota * pct) / 100);
}

/**
 * Libro registro de facturas RECIBIDAS: una fila por gasto y tipo de IVA (los gastos sin IVA
 * generan una fila con tipo 0). Los tickets simplificados figuran con IVA deducible 0.
 */
export function libroRecibidas(gastos: GastoRecibido[], anio: number, trimestre?: Trimestre): FilaRecibida[] {
  const filas: FilaRecibida[] = [];
  const ordenados = gastos
    .filter((g) => enPeriodo(g.fecha, anio, trimestre))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));

  for (const g of ordenados) {
    const ivas = ivasDeGasto(g);
    const lineas = ivas.length > 0 ? ivas : [{ iva_pct: 0, base: g.base_imponible, cuota: 0 }];
    const operacion: TipoOperacion = g.operacion ?? "general";
    lineas.forEach((iva, i) => {
      // El recargo y la retención del documento se imputan una sola vez (primera línea).
      const recargo = i === 0 ? g.recargo_eq : 0;
      const retencion = i === 0 ? g.retencion_irpf : 0;
      filas.push({
        fecha: g.fecha.slice(0, 10),
        numero: g.numero_factura ?? "",
        nif: g.proveedor_nif ?? "",
        proveedor: g.proveedor_nombre ?? "",
        tipoDocumento: ETIQUETA_DOCUMENTO[g.tipo_documento],
        categoria: etiquetaCategoria(g.categoria),
        operacion: ETIQUETA_OPERACION[operacion],
        tipoIva: iva.iva_pct,
        base: iva.base,
        cuotaIva: iva.cuota,
        recargo,
        deduciblePct: g.deducible_pct,
        cuotaDeducible: ivaDeducibleLinea(g, iva.cuota),
        retencion,
        total: deCentimos(aCentimos(iva.base) + aCentimos(iva.cuota) + aCentimos(recargo) - aCentimos(retencion)),
      });
    });
  }
  return filas;
}

/** Libro de BIENES DE INVERSIÓN con la amortización del ejercicio y la acumulada a 31/12. */
export function libroBienes(bienes: BienLibro[], anio: number): FilaBien[] {
  return bienes
    .filter((b) => anioDe(b.fechaAdquisicion) <= anio && !(b.fechaBaja && anioDe(b.fechaBaja) < anio))
    .sort((a, b) => a.fechaAdquisicion.localeCompare(b.fechaAdquisicion) || a.descripcion.localeCompare(b.descripcion, "es"))
    .map((b) => {
      const acumulada = amortizacionAcumulada(b, anio);
      return {
        descripcion: b.descripcion,
        fechaAdquisicion: b.fechaAdquisicion.slice(0, 10),
        nifProveedor: b.nifProveedor ?? "",
        numeroFactura: b.numeroFactura ?? "",
        valorAdquisicion: b.valorAdquisicion,
        valorResidual: b.valorResidual,
        vidaUtil: b.vidaUtilAnios,
        coefPct: b.coefPct && b.coefPct > 0 ? b.coefPct : b.vidaUtilAnios > 0 ? r2(100 / b.vidaUtilAnios) : 0,
        ivaSoportado: b.ivaSoportado ?? 0,
        amortizacionEjercicio: cuotaAmortizacion(b, anio),
        amortizacionAcumulada: acumulada,
        valorNeto: deCentimos(aCentimos(b.valorAdquisicion) - aCentimos(acumulada)),
        fechaBaja: b.fechaBaja ? b.fechaBaja.slice(0, 10) : "",
      };
    });
}

/** Conjunto de los tres libros de un ejercicio (o de un trimestre para Expedidas y Recibidas). */
export function construirLibros(
  entrada: { facturas: FacturaLibro[]; gastos: GastoRecibido[]; bienes: BienLibro[] },
  anio: number,
  trimestre?: Trimestre,
): LibrosRegistro {
  return {
    expedidas: libroExpedidas(entrada.facturas, anio, trimestre),
    recibidas: libroRecibidas(entrada.gastos, anio, trimestre),
    bienes: libroBienes(entrada.bienes, anio),
  };
}

/** Totales de las columnas marcadas con `sumar`, calculados en céntimos. */
export function totalesLibro<T extends object>(columnas: Columna<T>[], filas: T[]): Partial<Record<keyof T & string, number>> {
  const t: Partial<Record<keyof T & string, number>> = {};
  for (const c of columnas) {
    if (!c.sumar) continue;
    let suma = 0;
    for (const f of filas) suma += aCentimos(Number((f as Record<string, unknown>)[c.clave]) || 0);
    t[c.clave] = deCentimos(suma);
  }
  return t;
}
