/** Motor tributario español (funciones puras). Punto de entrada único: `@/lib/fiscal`. */
export * from "./types";
export { modelo303, type Opciones303, ivasDeGasto, TIPOS_IVA, RECARGO_POR_TIPO, fusionarDesgloses } from "./iva";
export {
  modelo130,
  modelo100,
  regla70,
  regla70Ejercicio,
  ingresosProfesionales,
  ingresosAcumulados,
  retencionesAcumuladas,
  gastosAcumulados,
  gastoDeducibleIRPF,
  aplicarEscala,
  ESCALA_ESTATAL_GENERAL,
  ESCALA_AUTONOMICA_SUPLETORIA,
  MINIMO_PERSONAL,
  DIFICIL_JUSTIFICACION_MAX,
  parametrosDificilJustificacion,
  minoracion130,
  DIFICIL_JUSTIFICACION_PCT,
  REGLA_70_PCT,
} from "./irpf";
export { modelo111, modelo115, modelo190, modelo180 } from "./retenciones";
export { modelo349, UMBRAL_349_MENSUAL } from "./intracomunitarias";
export { aplicarSustituciones } from "./rectificativas";
export { modelo390, modelo347, estadoUmbral347, UMBRAL_347, ALERTA_347_PCT } from "./anual";
export {
  esBienDeInversion,
  tablaAmortizacion,
  cuotaAmortizacion,
  cuotaAnualCompleta,
  amortizacionAcumulada,
  amortizacionEjercicio,
  tipoAnualAmortizacion,
  UMBRAL_BIEN_INVERSION,
} from "./amortizacion";
export { proximosPlazos, calendarioAnio, diasRestantes, avisosPlazos, ajustarInhabil, DIAS_AVISO } from "./plazos";
export { aCentimos, deCentimos, trimestreDe, enTrimestre, hastaTrimestre, normalizaNif, fechaDeDate } from "./util";
