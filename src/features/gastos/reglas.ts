/**
 * Reglas de negocio del formulario de gastos (puras, sin red ni DOM). La base de datos impone las básicas
 * (trigger `trg_gasto_reglas`); aquí se anticipan y se añaden avisos fiscales antes de guardar.
 */
import { LIMITE_LIBRE_AMORTIZACION } from "@/lib/fiscal/amortizacion";
import { normalizarNif, validarNif } from "@/lib/nif";
import {
  TIPOS_IVA,
  type BorradorBienInversion, type BorradorGasto, type CategoriaGasto, type DesgloseIva, type MetodoPago,
  type TicketParseado, type TipoDocumento, type TipoIva, type TipoRetencion,
} from "@/lib/scanner/tipos";
import { eur, r2 } from "@/lib/utils";

export const LIMITE_EFECTIVO = 1000;
export const VIDA_UTIL_DEFECTO = 4;

/* ============================ Totales y clasificación ============================ */

export interface TotalesGasto {
  base: number;
  cuota: number;
  recargo: number;
  /** base + IVA + recargo (antes de retención): es lo que se guarda en `gastos.total`. */
  total: number;
  retencion: number;
  /** total − retención: lo que realmente se paga al proveedor. */
  liquido: number;
}

export function totalesBorrador(b: Pick<BorradorGasto, "desglose" | "recargo_eq" | "retencion_irpf">): TotalesGasto {
  const base = r2(b.desglose.reduce((s, d) => s + (d.base || 0), 0));
  const cuota = r2(b.desglose.reduce((s, d) => s + (d.cuota || 0), 0));
  const recargo = r2(b.recargo_eq || 0);
  const total = r2(base + cuota + recargo);
  const retencion = r2(b.retencion_irpf || 0);
  return { base, cuota, recargo, total, retencion, liquido: r2(total - retencion) };
}

/** Igual que el trigger: sin NIF del receptor, o si ya es ticket, el documento es un ticket simplificado. */
export function tipoDocumentoEfectivo(b: Pick<BorradorGasto, "tipo_documento" | "nif_receptor_presente">): TipoDocumento {
  return b.tipo_documento === "ticket_simplificado" || !b.nif_receptor_presente ? "ticket_simplificado" : b.tipo_documento;
}

export const ivaDeducible = (b: Pick<BorradorGasto, "tipo_documento" | "nif_receptor_presente">) =>
  tipoDocumentoEfectivo(b) !== "ticket_simplificado";

export function necesitaBienInversion(b: Pick<BorradorGasto, "categoria" | "desglose" | "recargo_eq" | "retencion_irpf">): boolean {
  return b.categoria === "equipos" && totalesBorrador(b).base > LIMITE_LIBRE_AMORTIZACION;
}

export const exigeJustificacion = (c: CategoriaGasto) => c === "dietas" || c === "kilometraje";

export function cuotaDe(base: number, pct: number): number {
  return r2((base * pct) / 100);
}

/** Une filas con el mismo tipo de IVA y descarta las vacías (una fila por tipo en `gastos_iva`). */
export function agruparDesglose(filas: DesgloseIva[]): DesgloseIva[] {
  const mapa = new Map<TipoIva, DesgloseIva>();
  for (const f of filas) {
    if (!f.base && !f.cuota) continue;
    const previo = mapa.get(f.iva_pct);
    mapa.set(f.iva_pct, previo
      ? { iva_pct: f.iva_pct, base: r2(previo.base + f.base), cuota: r2(previo.cuota + f.cuota) }
      : { iva_pct: f.iva_pct, base: r2(f.base), cuota: r2(f.cuota) });
  }
  return [...mapa.values()].sort((a, b) => b.iva_pct - a.iva_pct);
}

/* ============================ Validación ============================ */

export interface Evaluacion {
  /** Impiden guardar (la BD los rechazaría o el dato no tiene sentido). */
  errores: string[];
  /** Solo informan. */
  avisos: string[];
}

export function evaluarBorrador(b: BorradorGasto, hoyISO: string): Evaluacion {
  const errores: string[] = [];
  const avisos: string[] = [];
  const t = totalesBorrador(b);
  const ticket = tipoDocumentoEfectivo(b) === "ticket_simplificado";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fecha)) errores.push("Indica la fecha del gasto.");
  else if (b.fecha > hoyISO) avisos.push("La fecha del gasto es posterior a hoy: revísala.");
  if (t.total <= 0) errores.push("El importe total debe ser mayor que 0.");
  if (exigeJustificacion(b.categoria) && b.justificacion.trim() === "") {
    errores.push("Dietas y kilometraje exigen justificación: motivo, lugar y fecha del desplazamiento.");
  }
  if (!(b.deducible_pct >= 0 && b.deducible_pct <= 100)) errores.push("El porcentaje deducible debe estar entre 0 y 100.");
  if (necesitaBienInversion(b)) {
    if (!b.bien || b.bien.descripcion.trim() === "") errores.push("Describe el bien de inversión para darlo de alta.");
    else if (!(b.bien.vida_util_anios >= 1 && b.bien.vida_util_anios <= 50)) errores.push("La vida útil del bien debe estar entre 1 y 50 años.");
  }

  if (ticket) {
    avisos.push(
      "Ticket simplificado: el IVA soportado NO es deducible (la base de datos lo fuerza). Pide factura completa con tu NIF si quieres deducirlo.",
    );
  } else if (b.tipo_documento === "factura_completa" && !b.nif_receptor_presente) {
    avisos.push("Sin tu NIF como destinatario el documento se trata como ticket simplificado.");
  }
  const nif = normalizarNif(b.proveedor_nif);
  if (nif === "") avisos.push("Sin NIF del proveedor no se pueden detectar facturas duplicadas.");
  else if (!validarNif(nif).valido) avisos.push("El NIF del proveedor no supera la validación del dígito de control: revísalo.");
  if (b.desglose.length === 0) avisos.push("Sin desglose de IVA: añade al menos una fila (usa 0 % si es exento).");
  for (const d of b.desglose) {
    if (Math.abs(d.cuota - cuotaDe(d.base, d.iva_pct)) > 0.05) {
      avisos.push(`La cuota de IVA al ${d.iva_pct} % no coincide con la base (${eur(cuotaDe(d.base, d.iva_pct))} esperados).`);
    }
  }
  if (t.retencion > 0 && b.tipo_retencion === "ninguna") avisos.push("Hay retención de IRPF: elige si es profesional (111) o alquiler (115).");
  if (t.retencion > t.base && t.base > 0) avisos.push("La retención es mayor que la base imponible: revísala.");
  if (b.tipo_retencion !== "ninguna" && t.retencion === 0) avisos.push("Has elegido un tipo de retención pero el importe retenido es 0.");
  if (!b.afecto_actividad) avisos.push("Gasto no afecto a la actividad: no será deducible.");
  if (necesitaBienInversion(b)) {
    avisos.push(`Equipos con base superior a ${eur(LIMITE_LIBRE_AMORTIZACION)}: no se deducen de golpe, se dan de alta como bien y se amortizan.`);
  }
  if (b.metodo_pago === "efectivo" && t.total < LIMITE_EFECTIVO && t.total >= 600) {
    avisos.push("Pago en efectivo: recuerda que el límite legal es de menos de 1.000 € por operación.");
  }
  if (b.categoria === "dietas") {
    avisos.push(
      "Dietas (art. 30.2.5.ª c LIRPF y art. 9 RIRPF): solo es deducible la manutención en establecimientos de restauración y hostelería, pagada con medio electrónico, en un desplazamiento distinto de tu municipio, hasta 26,67 €/día en España (53,34 € con pernocta) y 48,08 €/91,35 € en el extranjero. El exceso y los pagos en efectivo no son deducibles.",
    );
    if (b.metodo_pago === "efectivo") avisos.push("Dieta pagada en efectivo: NO es deducible (exige pago con tarjeta u otro medio electrónico).");
  }
  if (b.categoria === "seguros") {
    avisos.push("Si es un seguro médico (tú, cónyuge e hijos menores de 25 que convivan), en IRPF solo se deducen 500 € por persona y año (1.500 € con discapacidad): indica el % de IRPF que corresponda.");
  }
  if (b.categoria === "kilometraje") {
    avisos.push(
      "Kilometraje: un autónomo titular NO puede deducir una tarifa por km (los 0,26 €/km son para trabajadores). Se deducen los gastos reales del vehículo afecto (combustible, seguro, amortización…) con el porcentaje de afectación que puedas probar.",
    );
  }
  if (b.metodo_pago === "efectivo" && t.total >= LIMITE_EFECTIVO) {
    avisos.push("Los pagos en efectivo de 1.000 € o más se sancionan con el 25 % del importe pagado en efectivo (art. 7 Ley 7/2012) y pueden dejar el gasto sin deducción: confírmalo con tu gestoría.");
  }
  return { errores, avisos };
}

/* ============================ Borradores ============================ */

export function bienPorDefecto(b: Pick<BorradorGasto, "concepto" | "proveedor_nombre">): BorradorBienInversion {
  return {
    descripcion: (b.concepto || b.proveedor_nombre || "").trim(),
    vida_util_anios: VIDA_UTIL_DEFECTO,
    coef_amortizacion_pct: null,
    valor_residual: 0,
  };
}

/** Mantiene `bien` coherente con la categoría y el importe (crea el borrador del bien o lo quita). */
export function sincronizarBien(b: BorradorGasto): BorradorGasto {
  const necesita = necesitaBienInversion(b);
  if (necesita && !b.bien) return { ...b, bien: bienPorDefecto(b) };
  if (!necesita && b.bien) return { ...b, bien: null };
  return b;
}

export function borradorVacio(hoy: string): BorradorGasto {
  return {
    proveedor_nombre: "", proveedor_nif: "", fecha: hoy, numero_factura: "", concepto: "",
    tipo_documento: "factura_completa", nif_receptor_presente: true,
    metodo_pago: "transferencia", categoria: "otros", deducible_pct: 100, deducible_irpf_pct: null, operacion: "general", afecto_actividad: true, epigrafe_id: null,
    tipo_retencion: "ninguna", retencion_irpf: 0, recargo_eq: 0, justificacion: "", notas: "",
    desglose: [{ iva_pct: 21, base: 0, cuota: 0 }], validado: true, bien: null,
  };
}

export function borradorDesdeParseo(p: TicketParseado, hoy: string): BorradorGasto {
  const vacio = borradorVacio(hoy);
  const ticket = p.tipo_documento === "ticket_simplificado";
  let desglose = p.desglose_iva.map((d) => ({ ...d }));
  if (desglose.length === 0 && p.total !== null) {
    // Sin desglose fiable: se propone 21 % calculado desde el total para que el usuario lo corrija.
    const base = r2(p.total / 1.21);
    desglose = [{ iva_pct: 21, base, cuota: r2(p.total - base) }];
  }
  const b: BorradorGasto = {
    ...vacio,
    proveedor_nombre: p.proveedor ?? "",
    proveedor_nif: p.nif_proveedor ?? "",
    fecha: p.fecha ?? hoy,
    numero_factura: p.numero_factura ?? "",
    tipo_documento: p.tipo_documento,
    nif_receptor_presente: p.nif_receptor_presente,
    metodo_pago: p.metodo_pago ?? (ticket ? "tarjeta" : "transferencia"),
    categoria: p.categoria,
    tipo_retencion: p.tipo_retencion,
    retencion_irpf: p.retencion_irpf ?? 0,
    desglose,
    validado: p.avisos.length === 0 && p.confianza >= 0.8,
  };
  return sincronizarBien(b);
}

/* ============================ Filas de base de datos ============================ */

export function filaGasto(b: BorradorGasto) {
  const t = totalesBorrador(b);
  const tipo = tipoDocumentoEfectivo(b);
  const retencion = t.retencion;
  const tipoRet: TipoRetencion = retencion > 0 ? (b.tipo_retencion === "ninguna" ? "profesional" : b.tipo_retencion) : "ninguna";
  return {
    proveedor_nombre: b.proveedor_nombre.trim() || null,
    proveedor_nif: normalizarNif(b.proveedor_nif) || null,
    fecha: b.fecha,
    numero_factura: b.numero_factura.trim() || null,
    concepto: b.concepto.trim() || null,
    base_imponible: t.base,
    cuota_iva: t.cuota,
    recargo_eq: t.recargo,
    retencion_irpf: retencion,
    total: t.total,
    categoria: b.categoria,
    deducible_pct: b.deducible_pct,
    deducible_irpf_pct: b.deducible_irpf_pct ?? null,
    operacion: b.operacion ?? "general",
    tipo_documento: tipo,
    metodo_pago: b.metodo_pago as MetodoPago,
    nif_receptor_presente: b.nif_receptor_presente,
    iva_deducible: tipo !== "ticket_simplificado",
    afecto_actividad: b.afecto_actividad,
    epigrafe_id: b.epigrafe_id,
    tipo_retencion: tipoRet,
    es_bien_inversion: necesitaBienInversion(b),
    justificacion: b.justificacion.trim() || null,
    notas: b.notas.trim() || null,
    validado: b.validado,
  };
}

export function filasIva(b: BorradorGasto, empresaId: string, gastoId: string) {
  return agruparDesglose(b.desglose).map((d) => ({ empresa_id: empresaId, gasto_id: gastoId, iva_pct: d.iva_pct, base: d.base, cuota: d.cuota }));
}

/** Fila de `bienes_inversion` (IVA soportado solo si es deducible). */
export function filaBien(b: BorradorGasto, empresaId: string, gastoId: string) {
  if (!b.bien) return null;
  const t = totalesBorrador(b);
  return {
    empresa_id: empresaId,
    gasto_id: gastoId,
    descripcion: b.bien.descripcion.trim(),
    fecha_adquisicion: b.fecha,
    // El IVA que no se puede deducir forma parte del valor que se amortiza.
    valor_adquisicion: r2(t.base + t.recargo + t.cuota - (ivaDeducible(b) ? cuotaDe(t.cuota, b.deducible_pct) : 0)),
    valor_residual: r2(b.bien.valor_residual || 0),
    vida_util_anios: Math.round(b.bien.vida_util_anios),
    coef_amortizacion_pct: b.bien.coef_amortizacion_pct,
    iva_soportado: ivaDeducible(b) ? t.cuota : 0,
    nif_proveedor: normalizarNif(b.proveedor_nif) || null,
    numero_factura: b.numero_factura.trim() || null,
  };
}

/** Ruta en Storage: `<empresa_id>/<yyyy-mm>/<uuid>.pdf` (el mes es el de la fecha del gasto). */
export function rutaArchivo(empresaId: string, fecha: string, id: string): string {
  const mes = /^\d{4}-\d{2}/.test(fecha) ? fecha.slice(0, 7) : new Date().toISOString().slice(0, 7);
  return `${empresaId}/${mes}/${id}.pdf`;
}

/* ============================ Edición: de fila a borrador ============================ */

export interface FilaGastoDb {
  id: string;
  fecha: string;
  proveedor_nombre: string | null;
  proveedor_nif: string | null;
  numero_factura: string | null;
  concepto: string | null;
  base_imponible: number | string;
  cuota_iva: number | string;
  recargo_eq: number | string;
  retencion_irpf: number | string;
  total: number | string;
  categoria: CategoriaGasto;
  deducible_pct: number | string;
  deducible_irpf_pct?: number | string | null;
  operacion?: "general" | "intracomunitaria_roi" | "inversion_sujeto_pasivo" | null;
  archivo_path: string | null;
  validado: boolean;
  tipo_documento: TipoDocumento;
  metodo_pago: MetodoPago;
  nif_receptor_presente: boolean;
  iva_deducible: boolean;
  afecto_actividad: boolean;
  epigrafe_id: string | null;
  tipo_retencion: TipoRetencion;
  justificacion: string | null;
  notas: string | null;
  es_bien_inversion: boolean;
  pdf_paginas: number | null;
}

export interface FilaBienDb {
  id: string;
  descripcion: string;
  vida_util_anios: number;
  coef_amortizacion_pct: number | string | null;
  valor_residual: number | string;
}

const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const esTipoIva = (x: number): x is TipoIva => (TIPOS_IVA as readonly number[]).includes(x);

export function borradorDesdeFila(
  g: FilaGastoDb,
  iva: { iva_pct: number | string; base: number | string; cuota: number | string }[],
  bien: FilaBienDb | null,
): BorradorGasto {
  const desglose: DesgloseIva[] = iva
    .map((i) => ({ iva_pct: n(i.iva_pct), base: n(i.base), cuota: n(i.cuota) }))
    .filter((i): i is DesgloseIva => esTipoIva(i.iva_pct));
  return {
    proveedor_nombre: g.proveedor_nombre ?? "",
    proveedor_nif: g.proveedor_nif ?? "",
    fecha: g.fecha,
    numero_factura: g.numero_factura ?? "",
    concepto: g.concepto ?? "",
    tipo_documento: g.tipo_documento,
    nif_receptor_presente: g.nif_receptor_presente,
    metodo_pago: g.metodo_pago,
    categoria: g.categoria,
    deducible_pct: n(g.deducible_pct),
    deducible_irpf_pct: g.deducible_irpf_pct === null || g.deducible_irpf_pct === undefined ? null : n(g.deducible_irpf_pct),
    operacion: g.operacion ?? "general",
    afecto_actividad: g.afecto_actividad,
    epigrafe_id: g.epigrafe_id,
    tipo_retencion: g.tipo_retencion,
    retencion_irpf: n(g.retencion_irpf),
    recargo_eq: n(g.recargo_eq),
    justificacion: g.justificacion ?? "",
    notas: g.notas ?? "",
    desglose: desglose.length ? desglose : [{ iva_pct: 21, base: n(g.base_imponible), cuota: n(g.cuota_iva) }],
    validado: g.validado,
    bien: bien
      ? {
          descripcion: bien.descripcion,
          vida_util_anios: bien.vida_util_anios,
          coef_amortizacion_pct: bien.coef_amortizacion_pct === null ? null : n(bien.coef_amortizacion_pct),
          valor_residual: n(bien.valor_residual),
        }
      : null,
  };
}

/* ============================ Listado: periodos y totales ============================ */

export type PresetPeriodo = "mes" | "trimestre" | "anio" | "anio_anterior" | "todo" | "personalizado";

export const ETIQUETA_PERIODO: Record<PresetPeriodo, string> = {
  mes: "Este mes",
  trimestre: "Este trimestre",
  anio: "Este año",
  anio_anterior: "Año anterior",
  todo: "Todo",
  personalizado: "Personalizado",
};

const iso = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export function rangoPeriodo(preset: PresetPeriodo, hoy: Date): { desde: string | null; hasta: string | null } {
  const y = hoy.getFullYear();
  const m = hoy.getMonth() + 1;
  switch (preset) {
    case "mes":
      return { desde: iso(y, m, 1), hasta: iso(y, m, new Date(y, m, 0).getDate()) };
    case "trimestre": {
      const t0 = Math.floor((m - 1) / 3) * 3 + 1;
      return { desde: iso(y, t0, 1), hasta: iso(y, t0 + 2, new Date(y, t0 + 2, 0).getDate()) };
    }
    case "anio":
      return { desde: iso(y, 1, 1), hasta: iso(y, 12, 31) };
    case "anio_anterior":
      return { desde: iso(y - 1, 1, 1), hasta: iso(y - 1, 12, 31) };
    default:
      return { desde: null, hasta: null };
  }
}

export interface FilaResumen {
  base_imponible: number | string;
  cuota_iva: number | string;
  total: number | string;
  deducible_pct: number | string;
  afecto_actividad: boolean;
  iva_deducible: boolean;
  validado: boolean;
}

export function totalesLista(filas: FilaResumen[]) {
  let base = 0, cuota = 0, total = 0, ivaSoportado = 0, deducible = 0, sinValidar = 0;
  for (const f of filas) {
    base += n(f.base_imponible);
    cuota += n(f.cuota_iva);
    total += n(f.total);
    if (f.iva_deducible) ivaSoportado += n(f.cuota_iva);
    if (f.afecto_actividad) deducible += (n(f.base_imponible) * n(f.deducible_pct)) / 100;
    if (!f.validado) sinValidar++;
  }
  return { cantidad: filas.length, base: r2(base), cuota: r2(cuota), total: r2(total), ivaSoportado: r2(ivaSoportado), deducible: r2(deducible), sinValidar };
}
