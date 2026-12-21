/** Tipos del cotizador de Seguro Decenal de Daños y OCT (Organismo de Control Técnico). */

export type ModoPresupuesto = "combinado" | "decenal" | "oct";

export type TipoControlObra = "con_oct_inicio" | "sin_control_inicio";

export type CoberturaId =
  | "imp_cubiertas_fachadas"
  | "recurso_contratista"
  | "recurso_proyectista"
  | "recurso_direccion_obra"
  | "habitabilidad";

export type CoberturaAdicional = {
  id: CoberturaId;
  nombre: string;
  activa: boolean;
  /** Porcentaje adicional sobre la suma asegurada (ej. 0.15 para 0,15 %). */
  tasaPct: number;
};

export type MisionOctId =
  | "E_plus"
  | "E_plus2"
  | "E0"
  | "T2_T3"
  | "P"
  | "C"
  | "C0"
  | "S"
  | "T4"
  | "TH"
  | "PS"
  | "PE"
  | "M";

export type UnidadMision = "fijo" | "ud" | "mes";

export type MisionOct = {
  id: MisionOctId;
  codigo: string;
  nombre: string;
  detalle?: string;
  unidad: UnidadMision;
  activa: boolean;
  cantidad: number;
  precioUnitario: number;
};

/** Tarifas configurables y marca de cabecera (persistibles por empresa en localStorage). */
export type TarifasConfig = {
  /* Marca / cabecera del PDF */
  mediadorNombre: string;
  mediadorCif: string;
  autorizacionDgs: string;
  companiaDefecto: string;
  octEntidadNombre: string;
  octEntidadCif: string;
  contactoWeb: string;
  contactoTelefono: string;
  contactoEmail: string;
  /** Logo personalizado en DataURL (opcional; si es null se usa el logo de la app). */
  logoDataUrl: string | null;

  /* Parámetros base Seguro Decenal */
  tasaBasePct: number;
  primaMinima: number;
  impuestosPct: number;
  gastosTecnicos: number;
  gastosNotariales: number;
  franquiciaPct: number;
  franquiciaMax: number;
  primerPagoPct: number;

  /* Parámetros base OCT */
  octMisionEBase: number;
  octRecargoSinInicio: number;
  octIvaPct: number;
  octPreciosMisiones: Record<MisionOctId, number>;
};

export type DatosPromotor = {
  terceroId: string | null;
  nombre: string;
  nif: string;
  direccion: string;
  localidad: string;
  personaContacto: string;
  telefono: string;
  email: string;
};

export type DatosObra = {
  tipoConstruccion: string;
  construccion: string;
  tipoControl: TipoControlObra;
  direccion: string;
  localidad: string;
  coordenadasGps: string;
  numViviendas: number;
  numPlantasSobreRasante: number;
  superficieSobreRasante: number;
  numSotanos: number;
  superficieBajoRasante: number;
  sumaAsegurada: number;
  estudioGeotecnico: boolean;
  pendienteSuperior15: boolean;
  materialesInnovadores: boolean;
  compania: string;
};

export type EntradaPresupuesto = {
  modo: ModoPresupuesto;
  fecha: string;
  validezDias: number;
  refDecenal: string;
  refOct: string;
  promotor: DatosPromotor;
  obra: DatosObra;
  /* Ajustes específicos de este presupuesto (inicializados desde TarifasConfig) */
  tasaBasePct: number;
  primaMinima: number;
  impuestosPct: number;
  gastosTecnicos: number;
  gastosNotariales: number;
  franquiciaPct: number;
  franquiciaMax: number;
  primerPagoPct: number;
  coberturas: CoberturaAdicional[];
  /* OCT */
  octMisionE: number;
  octRecargoSinInicio: number;
  octIvaPct: number;
  misionesOct: MisionOct[];
  notas: string;
};

export type ResultadoDecenal = {
  tasaBasePct: number;
  tasaCoberturasPct: number;
  tasaTotalPct: number;
  primaCalculada: number;
  aplicaPrimaMinima: boolean;
  primaNeta: number;
  impuestos: number;
  gastosTecnicos: number;
  primaTotal: number;
  gastosNotariales: number;
  totalConNotaria: number;
  franquiciaPct: number;
  franquiciaMax: number;
  pagoFraccionado: boolean;
  primerPago: {
    pct: number;
    primaNeta: number;
    impuestos: number;
    primaTotal: number;
  };
  segundoPago: {
    pct: number;
    primaNeta: number;
    impuestos: number;
    gastosTecnicos: number;
    primaTotal: number;
    gastosNotariales: number;
  };
};

export type ResultadoOct = {
  misionE: number;
  recargoSinInicio: number;
  misionesExtras: {
    id: MisionOctId;
    codigo: string;
    nombre: string;
    unidad: UnidadMision;
    cantidad: number;
    precioUnitario: number;
    subtotal: number;
  }[];
  totalExtras: number;
  baseImponible: number;
  ivaPct: number;
  cuotaIva: number;
  totalConIva: number;
  hitosPago: {
    numero: 1 | 2 | 3;
    titulo: string;
    base: number;
    iva: number;
    total: number;
  }[];
};

export type ResultadoPresupuesto = {
  incluyeDecenal: boolean;
  incluyeOct: boolean;
  decenal: ResultadoDecenal;
  oct: ResultadoOct;
  totalOperacion: number;
};
