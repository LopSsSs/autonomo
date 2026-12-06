/**
 * Tipos del motor tributario. Todo el módulo `src/lib/fiscal` es PURO:
 * sin Supabase, sin React, sin efectos. Los importes llegan en euros (number)
 * y se acumulan internamente en céntimos para evitar errores de coma flotante.
 *
 * Convención de signo: las facturas rectificativas llevan importes en NEGATIVO
 * y el motor los suma con su signo (restan del trimestre en que se emiten).
 */

export type TipoOperacion =
  | "general"
  | "exento"
  | "intracomunitaria_roi"
  | "inversion_sujeto_pasivo"
  | "no_sujeto";

export type TipoDocGasto = "factura_completa" | "ticket_simplificado" | "otro";
export type TipoRetencion = "ninguna" | "profesional" | "alquiler" | "trabajo";
export type Trimestre = 1 | 2 | 3 | 4;

/** Fecha en formato ISO `YYYY-MM-DD`. */
export type FechaISO = string;

export interface Periodo {
  anio: number;
  trimestre: Trimestre;
}

/* ------------------------------ Entradas ------------------------------ */

export interface LineaFactura {
  base: number;
  iva_pct: number;
  cuota_iva: number;
  /** Recargo de equivalencia: porcentaje aplicado (5,2 / 1,4 / 0,5) y cuota. */
  recargo_eq_pct?: number | null;
  cuota_recargo: number;
  irpf_pct: number;
  retencion: number;
  tipo_operacion: TipoOperacion;
  /** Línea marcada como exenta (la BD fuerza IVA 0 aunque el tipo sea "general"). */
  exento?: boolean;
  /** false si el epígrafe es empresarial/agrícola (no cuenta para la regla del 70 %). Por defecto true. */
  profesional?: boolean;
}

export interface FacturaEmitida {
  id: string;
  numero: string;
  fecha: FechaISO;
  tipo: "factura" | "rectificativa";
  receptor_nif: string | null;
  receptor_nombre: string | null;
  lineas: LineaFactura[];
  /** Factura que rectifica (solo rectificativas). */
  rectifica_a_id?: string | null;
  /** «S» sustitución (importes finales en positivo) o «I» diferencias (la variación). Ver `aplicarSustituciones`. */
  tipo_rectificativa?: "S" | "I" | null;
}

export interface GastoIVA {
  iva_pct: number;
  base: number;
  cuota: number;
}

export interface GastoRecibido {
  id: string;
  fecha: FechaISO;
  proveedor_nif: string | null;
  proveedor_nombre: string | null;
  numero_factura: string | null;
  tipo_documento: TipoDocGasto;
  categoria: string;
  base_imponible: number;
  cuota_iva: number;
  recargo_eq: number;
  retencion_irpf: number;
  total: number;
  /** % de deducibilidad del IVA soportado (0-100). Si `deducible_irpf_pct` no se informa, también rige para el IRPF. */
  deducible_pct: number;
  /**
   * % deducible en IRPF (0-100) cuando difiere del del IVA: p. ej. turismo 50 % en IVA y 0 % en IRPF, o suministros
   * de la vivienda (30 % × proporción de m²). null/undefined = el mismo que `deducible_pct`.
   */
  deducible_irpf_pct?: number | null;
  iva_deducible: boolean;
  afecto_actividad: boolean;
  tipo_retencion: TipoRetencion;
  es_bien_inversion: boolean;
  /** Medio de pago: una dieta pagada en efectivo no es deducible. */
  metodo_pago?: string | null;
  /** Si es ROI / inversión del sujeto pasivo, el motor autorrepercute el IVA. */
  operacion?: TipoOperacion;
  /** Desglose por tipo de IVA (tabla gastos_iva). Si falta se deduce de cuota_iva/base. */
  ivas: GastoIVA[];
}

/* ------------------------------ Modelo 303 ------------------------------ */

export interface DesgloseIVA {
  tipo: number;
  base: number;
  cuota: number;
  /** Base sujeta a recargo de equivalencia y su cuota (solo repercutido). */
  baseRecargo: number;
  cuotaRecargo: number;
}

export type ResultadoTipo = "a_ingresar" | "a_compensar" | "a_devolver" | "cero";

export interface Modelo303 {
  periodo: Periodo | null;
  repercutido: { porTipo: DesgloseIVA[]; base: number; cuota: number; recargo: number; total: number };
  /**
   * Autorrepercusión por ROI / inversión del sujeto pasivo. Se suma a `repercutido.total` y
   * (la parte deducible) a `soportado.cuota`, pero NO figura en los desgloses `porTipo`.
   */
  autorepercusion: { base: number; cuota: number; cuotaDeducible: number };
  soportado: {
    porTipo: DesgloseIVA[];
    base: number;
    cuota: number;
    /** Parte de `cuota` correspondiente a bienes de inversión. */
    cuotaBienesInversion: number;
  };
  /** IVA que NO se deduce y por qué (informativo). */
  noDeducible: {
    /** IVA de tickets simplificados (no dan derecho a deducción). */
    tickets: number;
    /** IVA de gastos no afectos a la actividad. */
    noAfecto: number;
    /** IVA de gastos sin derecho a deducir (iva_deducible=false o documento que no es factura completa). */
    sinDerecho: number;
    /** Parte del IVA no deducible por afección parcial (deducible_pct < 100). */
    parcial: number;
  };
  operacionesEspeciales: { exentas: number; noSujetas: number; entregasIntracomunitarias: number; inversionSujetoPasivo: number };
  /** repercutido.total − soportado.cuota (antes de compensar). */
  resultadoPrevio: number;
  compensacionAplicada: number;
  resultado: number;
  tipoResultado: ResultadoTipo;
  /** Cuotas pendientes de compensar que pasan al siguiente trimestre. */
  cuotasPendientes: number;
  avisos: string[];
}

/* ------------------------------ Regla del 70 % ------------------------------ */

export interface ResultadoRegla70 {
  ingresosProfesionales: number;
  conRetencion: number;
  /** 0-100 con 2 decimales. */
  porcentaje: number;
  exento: boolean;
  /** Importe adicional con retención necesario para alcanzar el 70 % (0 si ya se alcanza). */
  faltaParaExencion: number;
}

/* ------------------------------ Modelo 130 ------------------------------ */

export interface Entrada130 {
  anio: number;
  trimestre: Trimestre;
  /** Ingresos íntegros acumulados del año hasta el trimestre (bases, sin IVA). */
  ingresos: number;
  /** Gastos deducibles acumulados (SIN cuota RETA ni amortizaciones). */
  gastos: number;
  cuotaRETA: number;
  amortizaciones: number;
  retencionesSoportadas: number;
  pagosPrevios: number;
  /** Aplicar los gastos de difícil justificación (5 %, máx. 2.000 €/año; 10 % y 3.000 € en 2026). */
  dificilJustificacion: boolean;
  /** Resultado de la regla del 70 % del año anterior (si se conoce). */
  regla70?: ResultadoRegla70 | null;
  /** Rendimiento neto de actividades económicas del año anterior (de tu IRPF): decide la minoración de la casilla 13. */
  rendimientoNetoAnioAnterior?: number | null;
}

export interface Modelo130 {
  anio: number;
  trimestre: Trimestre;
  ingresos: number;
  gastosTotales: number;
  rendimientoPrevio: number;
  dificilJustificacion: number;
  rendimientoNeto: number;
  cuota20: number;
  retencionesSoportadas: number;
  pagosPrevios: number;
  /** cuota20 − retenciones − pagos previos (puede ser negativo). */
  resultadoBruto: number;
  /** Importe a ingresar teórico (≥ 0), sin tener en cuenta la exención. */
  aIngresarTeorico: number;
  /** Minoración aplicada por rendimientos netos bajos del año anterior (casilla 13). */
  minoracion: number;
  /** Importe a ingresar efectivo (0 si aplica la exención por regla del 70 %). */
  aIngresar: number;
  /** Exceso negativo que se arrastra (informativo). */
  arrastre: number;
  exentoRegla70: boolean;
  avisos: string[];
}

/* ------------------------------ Modelos 111 / 115 ------------------------------ */

export interface BloqueRetencion {
  perceptores: number;
  percepciones: number;
  retenciones: number;
}

export interface Modelo111 {
  periodo: Periodo | null;
  trabajo: BloqueRetencion;
  profesionales: BloqueRetencion;
  totalRetenciones: number;
  aIngresar: number;
}

export interface Modelo115 {
  periodo: Periodo | null;
  arrendadores: number;
  baseRetenciones: number;
  retenciones: number;
  aIngresar: number;
}

/* ------------------------------ Modelos 190 y 180 (resúmenes anuales de retenciones) ------------------------------ */

/** Clave 190: A = rendimientos del trabajo, G = actividades profesionales. */
export type Clave190 = "A" | "G";

export interface Perceptor190 {
  clave: Clave190;
  nif: string;
  nombre: string;
  percepciones: number;
  retenciones: number;
}

export interface Modelo190 {
  anio: number;
  perceptores: Perceptor190[];
  totalPercepciones: number;
  totalRetenciones: number;
  /** Perceptores sin NIF: no se pueden declarar hasta tenerlo. */
  sinNif: Perceptor190[];
  avisos: string[];
}

export interface Arrendador180 {
  nif: string;
  nombre: string;
  base: number;
  retenciones: number;
}

export interface Modelo180 {
  anio: number;
  arrendadores: Arrendador180[];
  totalBase: number;
  totalRetenciones: number;
  sinNif: Arrendador180[];
  avisos: string[];
}

/* ------------------------------ Modelo 349 (operaciones intracomunitarias) ------------------------------ */

/** E = entregas intracomunitarias, A = adquisiciones intracomunitarias (bienes). */
export type Clave349 = "E" | "A";

export interface Operacion349 {
  clave: Clave349;
  nif: string;
  nombre: string;
  base: number;
}

export interface Modelo349 {
  periodo: Periodo | null;
  operaciones: Operacion349[];
  totalEntregas: number;
  totalAdquisiciones: number;
  sinNif: Operacion349[];
  avisos: string[];
}

/* ------------------------------ Modelo 390 ------------------------------ */

export interface Modelo390 {
  anio: number;
  trimestres: Modelo303[];
  repercutido: { porTipo: DesgloseIVA[]; base: number; cuota: number; recargo: number; total: number };
  soportado: { porTipo: DesgloseIVA[]; base: number; cuota: number; cuotaBienesInversion: number };
  operacionesEspeciales: Modelo303["operacionesEspeciales"];
  volumenOperaciones: number;
  /** Suma de los importes a ingresar de los 4 trimestres. */
  ingresadoTrimestres: number;
  /** Resultado anual (repercutido − soportado). */
  resultadoAnual: number;
  /** Cuotas pendientes de compensar tras el 4T. */
  pendienteCompensar: number;
}

/* ------------------------------ Modelo 347 ------------------------------ */

export type ClaveOperacion347 = "A" | "B";
export type EstadoUmbral347 = "por_debajo" | "cerca" | "supera";

export interface Operacion347 {
  clave: ClaveOperacion347;
  nif: string;
  nombre: string;
  t1: number;
  t2: number;
  t3: number;
  t4: number;
  total: number;
  estado: EstadoUmbral347;
}

export interface Modelo347 {
  anio: number;
  umbral: number;
  declarables: Operacion347[];
  /** Terceros por encima del 80 % del umbral pero sin alcanzarlo (alerta preventiva). */
  alertas: Operacion347[];
  /** Operaciones sin NIF cuyo acumulado alcanza el umbral (no declarables hasta tener NIF). */
  sinNif: Operacion347[];
}

/* ------------------------------ Modelo 100 ------------------------------ */

export interface Tramo {
  /** Límite inferior del tramo (€). */
  desde: number;
  /** Límite superior; null = sin límite. */
  hasta: number | null;
  /** Tipo marginal en %. */
  tipo: number;
}

export interface Entrada100 {
  anio: number;
  ingresos: number;
  gastos: number;
  cuotaRETA: number;
  amortizaciones: number;
  dificilJustificacion: boolean;
  retenciones: number;
  pagosFraccionados: number;
  /** Mínimo personal y familiar (por defecto 5.550 €). */
  minimoPersonalFamiliar?: number;
  /** Otras reducciones de la base (p. ej. reducción art. 32 LIRPF, planes de pensiones). */
  otrasReducciones?: number;
  escalaEstatal?: Tramo[];
  escalaAutonomica?: Tramo[];
}

export interface Modelo100 {
  /** Siempre true: es una previsión, no una declaración. */
  esEstimacion: true;
  anio: number;
  ingresos: number;
  gastosTotales: number;
  rendimientoPrevio: number;
  dificilJustificacion: number;
  rendimientoNeto: number;
  baseLiquidable: number;
  cuotaEstatal: number;
  cuotaAutonomica: number;
  cuotaIntegra: number;
  retenciones: number;
  pagosFraccionados: number;
  /** Positivo = a ingresar; negativo = a devolver. */
  resultado: number;
  tipoMedio: number;
  avisos: string[];
}

/* ------------------------------ Amortización ------------------------------ */

export interface BienInversion {
  id: string;
  descripcion: string;
  fechaAdquisicion: FechaISO;
  valorAdquisicion: number;
  valorResidual: number;
  vidaUtilAnios: number;
  /** Coeficiente máximo anual (%) de las tablas de amortización; si falta se usa 1/vida útil. */
  coefPct?: number | null;
  fechaBaja?: FechaISO | null;
}

export interface FilaAmortizacion {
  anio: number;
  meses: number;
  cuota: number;
  acumulada: number;
  valorNeto: number;
}

/* ------------------------------ Plazos ------------------------------ */

export type ModeloId = "303" | "130" | "111" | "115" | "390" | "347" | "100" | "190" | "180" | "349";

export interface Plazo {
  /** Último día para presentar domiciliando el pago (solo modelos con ingreso). */
  finDomiciliacion?: FechaISO;
  modelo: ModeloId;
  descripcion: string;
  /** Periodo al que se refiere: "1T 2026", "Ejercicio 2025"… */
  periodo: string;
  inicio: FechaISO;
  fin: FechaISO;
  diasRestantes: number;
  /** abierto = hoy dentro del plazo; proximo = aún no empieza; vencido = pasó. */
  estado: "abierto" | "proximo" | "vencido";
  /** true si quedan ≤ 15 días (o el plazo está abierto y vence pronto). */
  urgente: boolean;
}
