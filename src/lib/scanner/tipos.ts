/** Tipos compartidos del módulo de gastos (escáner, OCR, reglas fiscales y cola offline). */

export const CATEGORIAS_GASTO = [
  "suministros", "alquiler", "servicios_profesionales", "material_oficina", "software", "transporte",
  "combustible", "comidas", "publicidad", "seguros", "formacion", "impuestos_tasas", "cuota_autonomo",
  "equipos", "otros", "dietas", "kilometraje",
] as const;
export type CategoriaGasto = (typeof CATEGORIAS_GASTO)[number];

export const ETIQUETA_CATEGORIA: Record<CategoriaGasto, string> = {
  suministros: "Suministros",
  alquiler: "Alquiler",
  servicios_profesionales: "Servicios profesionales",
  material_oficina: "Material de oficina",
  software: "Software y suscripciones",
  transporte: "Transporte",
  combustible: "Combustible",
  comidas: "Comidas",
  publicidad: "Publicidad",
  seguros: "Seguros",
  formacion: "Formación",
  impuestos_tasas: "Impuestos y tasas",
  cuota_autonomo: "Cuota de autónomo",
  equipos: "Equipos",
  otros: "Otros",
  dietas: "Dietas",
  kilometraje: "Kilometraje",
};

export const TIPOS_DOCUMENTO = ["factura_completa", "ticket_simplificado", "otro"] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];
export const ETIQUETA_TIPO_DOC: Record<TipoDocumento, string> = {
  factura_completa: "Factura completa",
  ticket_simplificado: "Ticket simplificado",
  otro: "Otro documento",
};

export const METODOS_PAGO = ["efectivo", "tarjeta", "transferencia", "domiciliacion", "bizum", "otro"] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];
export const ETIQUETA_METODO: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  domiciliacion: "Domiciliación",
  bizum: "Bizum",
  otro: "Otro",
};

export const TIPOS_RETENCION = ["ninguna", "profesional", "alquiler", "trabajo"] as const;
export type TipoRetencion = (typeof TIPOS_RETENCION)[number];
export const ETIQUETA_RETENCION: Record<TipoRetencion, string> = {
  ninguna: "Sin retención",
  profesional: "Profesional (modelo 111)",
  alquiler: "Alquiler (modelo 115)",
  trabajo: "Trabajo (modelo 111)",
};

export const TIPOS_IVA = [21, 10, 4, 0] as const;
export type TipoIva = (typeof TIPOS_IVA)[number];

/** Una fila de `gastos_iva`. */
export interface DesgloseIva {
  iva_pct: TipoIva;
  base: number;
  cuota: number;
}

/** Resultado de interpretar el texto de un ticket o factura. */
export interface TicketParseado {
  proveedor: string | null;
  nif_proveedor: string | null;
  /** `true` si el NIF extraído supera la validación del dígito de control. */
  nif_proveedor_valido: boolean;
  fecha: string | null; // YYYY-MM-DD
  numero_factura: string | null;
  base_imponible: number | null;
  /** Tipo principal (el de mayor base) cuando hay varios. */
  tipo_iva: TipoIva | null;
  cuota_iva: number | null;
  desglose_iva: DesgloseIva[];
  retencion_irpf: number | null;
  retencion_pct: number | null;
  tipo_retencion: TipoRetencion;
  /** Total de la factura (base + IVA), antes de descontar retención. */
  total: number | null;
  categoria: CategoriaGasto;
  metodo_pago: MetodoPago | null;
  tipo_documento: TipoDocumento;
  /** El NIF del autónomo receptor figura en el documento. */
  nif_receptor_presente: boolean;
  /** 0-1: confianza estimada del análisis (no del OCR). */
  confianza: number;
  avisos: string[];
}

/** Motores de lectura, del más barato al más caro: texto nativo del PDF, IA del servidor y OCR local. */
export type MotorOcr = "texto_pdf" | "claude" | "tesseract";

/** Contrato común de un motor de lectura (permite añadir motores sin tocar la orquestación). */
export interface MotorLectura<E> {
  id: MotorOcr;
  /** Devuelve null si el motor no puede leer esta entrada (y se pasa al siguiente). */
  leer(entrada: E): Promise<ResultadoOcr | null>;
}

/** Salida del motor OCR (texto + confianza) o de la API estructurada. */
export interface ResultadoOcr {
  texto: string;
  /** 0-1 */
  confianza: number;
  motor: MotorOcr;
  modelo: string;
  /** Si el motor devuelve campos ya estructurados (API de Claude). */
  estructurado?: Partial<TicketParseado> | null;
}

/* ============================ Borrador editable de un gasto ============================ */

/** Datos para dar de alta un bien de inversión (categoría equipos con base > 3.005,06 €). */
export interface BorradorBienInversion {
  descripcion: string;
  vida_util_anios: number;
  /** Coeficiente máximo anual (%); si es null se usa 1 / vida útil. */
  coef_amortizacion_pct: number | null;
  valor_residual: number;
}

/** Estado del formulario de revisión: se serializa tal cual en la cola offline. */
export interface BorradorGasto {
  proveedor_nombre: string;
  proveedor_nif: string;
  fecha: string; // YYYY-MM-DD
  numero_factura: string;
  concepto: string;
  tipo_documento: TipoDocumento;
  /** El NIF de la empresa figura como destinatario en el documento. */
  nif_receptor_presente: boolean;
  metodo_pago: MetodoPago;
  categoria: CategoriaGasto;
  deducible_pct: number;
  /** % deducible en IRPF si difiere del de IVA (p. ej. turismo: 50 % IVA y 0 % IRPF). null = el mismo que el de IVA. */
  deducible_irpf_pct?: number | null;
  /** Compra con autorrepercusión: ROI (adquisición intracomunitaria) o inversión del sujeto pasivo. */
  operacion?: "general" | "intracomunitaria_roi" | "inversion_sujeto_pasivo";
  afecto_actividad: boolean;
  epigrafe_id: string | null;
  tipo_retencion: TipoRetencion;
  retencion_irpf: number;
  recargo_eq: number;
  justificacion: string;
  notas: string;
  desglose: DesgloseIva[];
  validado: boolean;
  bien: BorradorBienInversion | null;
}

/** Lo que se guarda en `gastos.ocr_json`. */
export interface OcrGuardado {
  motor: MotorOcr | "manual";
  modelo: string;
  confianza: number;
  avisos: string[];
  texto: string;
  parseo: TicketParseado | null;
}
