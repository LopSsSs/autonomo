/** Tipos del módulo de facturación (espejo de las tablas de Supabase). */

export type TipoDoc = "presupuesto" | "albaran" | "factura" | "rectificativa";
export type EstadoDoc = "borrador" | "enviada" | "aceptada" | "rechazada" | "pagada" | "parcialmente_pagada" | "vencida" | "anulada";
export type TipoOperacion = "general" | "exento" | "intracomunitaria_roi" | "inversion_sujeto_pasivo" | "no_sujeto";
export type MedioPago = "transferencia" | "efectivo" | "tarjeta" | "domiciliacion" | "bizum" | "otro";
export type IvaPct = 21 | 10 | 4 | 0;
export type IrpfPct = 0 | 1 | 2 | 7 | 15;

export const TIPOS_DOC: TipoDoc[] = ["presupuesto", "albaran", "factura", "rectificativa"];

export const TIPO_LABEL: Record<TipoDoc, string> = {
  presupuesto: "Presupuesto",
  albaran: "Albarán",
  factura: "Factura",
  rectificativa: "Factura rectificativa",
};
export const TIPO_PLURAL: Record<TipoDoc, string> = {
  presupuesto: "Presupuestos",
  albaran: "Albaranes",
  factura: "Facturas",
  rectificativa: "Rectificativas",
};
export const TIPO_OPERACION_LABEL: Record<TipoOperacion, string> = {
  general: "Sujeta (general)",
  exento: "Exenta",
  intracomunitaria_roi: "Intracomunitaria (ROI)",
  inversion_sujeto_pasivo: "Inversión del sujeto pasivo",
  no_sujeto: "No sujeta",
};
export const MEDIO_PAGO_LABEL: Record<MedioPago, string> = {
  transferencia: "Transferencia",
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  domiciliacion: "Domiciliación",
  bizum: "Bizum",
  otro: "Otro",
};

/** Fila de `documentos`. */
export type Documento = {
  id: string;
  empresa_id: string;
  tipo: TipoDoc;
  estado: EstadoDoc;
  serie: string | null;
  anio: number | null;
  numero: number | null;
  numero_completo: string | null;
  fecha_emision: string | null;
  fecha_vencimiento: string | null;
  tercero_id: string | null;
  proyecto_id: string | null;
  documento_origen_id: string | null;
  rectifica_a_id: string | null;
  motivo_rectificacion: string | null;
  /** Columnas de la migración 0018 (ausentes antes de aplicarla). */
  es_simplificada?: boolean | null;
  tipo_rectificativa?: "S" | "I" | null;
  emisor_nif: string | null;
  emisor_nombre: string | null;
  receptor_nif: string | null;
  receptor_nombre: string | null;
  receptor_direccion: string | null;
  base_imponible: number;
  cuota_iva: number;
  recargo_eq: number;
  retencion_irpf: number;
  total: number;
  moneda: string;
  forma_pago: string | null;
  iban_cobro: string | null;
  notas: string | null;
  emitido_at: string | null;
  enviado_at: string | null;
  cadena_seq: number | null;
  hash_anterior: string | null;
  hash_actual: string | null;
  huella_registro: string | null;
  fecha_hora_registro: string | null;
  qr_payload: string | null;
  created_at: string;
  updated_at: string;
};

/** Fila de `documento_lineas`. */
export type Linea = {
  id: string;
  empresa_id: string;
  documento_id: string;
  orden: number;
  producto_id: string | null;
  epigrafe_id: string | null;
  concepto: string;
  cantidad: number;
  precio_unitario: number;
  descuento_pct: number;
  iva_pct: number;
  exento: boolean;
  tipo_operacion: TipoOperacion;
  recargo_eq_pct: number | null;
  irpf_pct: number;
  base: number;
  cuota_iva: number;
  cuota_recargo: number;
  retencion: number;
  total_linea: number;
};

export type Tercero = {
  id: string;
  empresa_id: string;
  tipo: "cliente" | "proveedor" | "ambos";
  nif: string | null;
  nombre: string;
  nombre_comercial: string | null;
  email: string | null;
  telefono: string | null;
  direccion: string | null;
  cp: string | null;
  ciudad: string | null;
  provincia: string | null;
  pais: string;
  condiciones_pago_dias: number;
  forma_pago: string | null;
  iban: string | null;
  recargo_equivalencia: boolean;
};

export type Producto = {
  id: string;
  referencia: string | null;
  descripcion: string;
  precio: number;
  iva_pct: number;
  exento: boolean;
  es_servicio: boolean;
  epigrafe_id: string | null;
};

export type Epigrafe = {
  id: string;
  codigo: string;
  descripcion: string;
  tipo: "profesional" | "empresarial" | "agricola" | "ganadera";
  retencion_pct: number;
};

export type Pago = {
  id: string;
  documento_id: string;
  importe: number;
  fecha: string;
  medio: MedioPago;
  notas: string | null;
};

export type EnlaceFirma = {
  id: string;
  documento_id: string;
  token: string;
  expira_at: string;
  estado: "pendiente" | "aceptado" | "rechazado";
  respondido_at: string | null;
  firmante_nombre: string | null;
  firmante_nif: string | null;
  ip: string | null;
  created_at: string;
};

/** Línea del formulario: los números se guardan como texto para poder teclear "1," sin perder el cursor. */
export type LineaForm = {
  key: string; // uuid; se usa también como id en la BD
  producto_id: string | null;
  epigrafe_id: string | null;
  concepto: string;
  cantidad: string;
  precio: string;
  descuento: string;
  iva: IvaPct;
  exento: boolean;
  tipo_operacion: TipoOperacion;
  /** Recargo de equivalencia aplicado a esta línea. */
  recargo: boolean;
  irpf: IrpfPct;
};

/** Número desde texto con coma o punto decimal. */
export function parseNum(s: string | number | null | undefined): number {
  if (typeof s === "number") return Number.isFinite(s) ? s : 0;
  if (!s) return 0;
  const v = Number(String(s).trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(v) ? v : 0;
}

/** Texto editable desde un número (sin ceros sobrantes, coma decimal). */
export function numTexto(n: number | string | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "";
  return String(Number(n)).replace(".", ",");
}

export const IVA_OPCIONES: IvaPct[] = [21, 10, 4, 0];
export const IRPF_OPCIONES: IrpfPct[] = [0, 1, 2, 7, 15];

/** Recargo de equivalencia legal según el tipo de IVA. */
export function recargoPorIva(iva: number): number {
  return iva === 21 ? 5.2 : iva === 10 ? 1.4 : iva === 4 ? 0.5 : 0;
}

export function nuevaClave(): string {
  return globalThis.crypto.randomUUID();
}
