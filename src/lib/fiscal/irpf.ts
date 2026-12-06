import { r2 } from "@/lib/utils";
import { esDietaEnEfectivo, ivasDeGasto, lineasAutorepercutidas } from "./iva";
import type {
  Entrada100,
  Entrada130,
  FacturaEmitida,
  GastoRecibido,
  Modelo100,
  Modelo130,
  ResultadoRegla70,
  Tramo,
  Trimestre,
} from "./types";
import { aCentimos, anioDe, deCentimos, hastaTrimestre } from "./util";

/* ======================= Constantes ======================= */

/** Gastos de difícil justificación (estimación directa simplificada): 5 % del rendimiento previo, máx. 2.000 €/año (art. 30 RIRPF). */
export const DIFICIL_JUSTIFICACION_PCT = 5;
export const DIFICIL_JUSTIFICACION_MAX = 2000;

/**
 * Porcentaje y tope de los gastos de difícil justificación por ejercicio.
 * El RDL 43/2026 (BOE 25-nov-2026, art. 2.Dos, DA 67.ª LIRPF) suma 5 puntos al porcentaje y fija un tope de 3.000 € SOLO para el
 * ejercicio 2026 (10 % / 3.000 €). Para los demás años rige el 5 % / 2.000 € salvo que se prorrogue: revisar cada año.
 */
export function parametrosDificilJustificacion(anio: number): { pct: number; max: number } {
  if (anio === 2026) return { pct: DIFICIL_JUSTIFICACION_PCT + 5, max: 3000 };
  return { pct: DIFICIL_JUSTIFICACION_PCT, max: DIFICIL_JUSTIFICACION_MAX };
}

/**
 * Minoración del pago fraccionado por rendimientos netos bajos (casilla 13 del modelo 130, art. 110.3.c RIRPF), por trimestre:
 * rendimiento neto de actividades económicas del año anterior ≤ 9.000 € → 100 € · ≤ 10.000 € → 75 € · ≤ 11.000 € → 50 € · ≤ 12.000 € → 25 €.
 */
export function minoracion130(rendimientoNetoAnioAnterior: number | null | undefined): number {
  if (rendimientoNetoAnioAnterior === null || rendimientoNetoAnioAnterior === undefined) return 0;
  const c = aCentimos(rendimientoNetoAnioAnterior);
  if (c <= 900000) return 100;
  if (c <= 1000000) return 75;
  if (c <= 1100000) return 50;
  if (c <= 1200000) return 25;
  return 0;
}
/** Tipo del pago fraccionado del modelo 130. */
export const PAGO_FRACCIONADO_PCT = 20;
/** Umbral de la regla del 70 %. */
export const REGLA_70_PCT = 70;
/** Mínimo personal del contribuyente (sin ajustes por edad, discapacidad ni descendientes). */
export const MINIMO_PERSONAL = 5550;

/**
 * Escala estatal general del IRPF (art. 63 LIRPF), base liquidable general. EDITABLE:
 * si el legislador cambia los tramos basta con actualizar este objeto.
 */
export const ESCALA_ESTATAL_GENERAL: Tramo[] = [
  { desde: 0, hasta: 12450, tipo: 9.5 },
  { desde: 12450, hasta: 20200, tipo: 12 },
  { desde: 20200, hasta: 35200, tipo: 15 },
  { desde: 35200, hasta: 60000, tipo: 18.5 },
  { desde: 60000, hasta: 300000, tipo: 22.5 },
  { desde: 300000, hasta: null, tipo: 24.5 },
];

/**
 * Escala autonómica SUPLETORIA (art. 74 LIRPF), aplicable cuando la comunidad no aprueba la suya.
 * Cada comunidad autónoma tiene la suya: sustitúyase aquí (o pásese en `Entrada100.escalaAutonomica`)
 * para afinar la previsión.
 */
export const ESCALA_AUTONOMICA_SUPLETORIA: Tramo[] = [
  { desde: 0, hasta: 12450, tipo: 9.5 },
  { desde: 12450, hasta: 20200, tipo: 12 },
  { desde: 20200, hasta: 35200, tipo: 15 },
  { desde: 35200, hasta: 60000, tipo: 18.5 },
  { desde: 60000, hasta: 300000, tipo: 22.5 },
  { desde: 300000, hasta: null, tipo: 24.5 },
];

/* ======================= Acumulados del ejercicio ======================= */

/** Ingresos íntegros (bases, sin IVA) del año hasta el trimestre indicado. Las rectificativas restan. */
export function ingresosAcumulados(facturas: FacturaEmitida[], anio: number, trimestre: Trimestre = 4): number {
  let c = 0;
  for (const f of facturas) {
    if (!hastaTrimestre(f.fecha, anio, trimestre)) continue;
    for (const l of f.lineas) c += aCentimos(l.base);
  }
  return deCentimos(c);
}

/** Retenciones de IRPF soportadas (practicadas por los clientes) en el año hasta el trimestre. */
export function retencionesAcumuladas(facturas: FacturaEmitida[], anio: number, trimestre: Trimestre = 4): number {
  let c = 0;
  for (const f of facturas) {
    if (!hastaTrimestre(f.fecha, anio, trimestre)) continue;
    for (const l of f.lineas) c += aCentimos(l.retencion);
  }
  return deCentimos(c);
}

/**
 * Gasto deducible en IRPF de un gasto concreto. El IVA y el IRPF tienen reglas propias, por eso hay DOS porcentajes:
 *   · `deducible_pct`       → IVA soportado que se deduce en el 303 (turismo 50 %, suministros según uso…)
 *   · `deducible_irpf_pct`  → parte del gasto que se acepta en IRPF (turismo 0 %, suministros 30 % × m² …);
 *                             si no se informa vale lo mismo que `deducible_pct`.
 *
 *   gasto IRPF = (base + recargo) × %IRPF + máx(0, IVA × %IRPF − IVA recuperado en el 303)
 *
 * El IVA que se recupera nunca resta de la base: con factura completa queda (base + recargo) × %IRPF; si el IVA no es
 * recuperable (ticket, autorrepercutido sin derecho) la parte afecta forma parte del gasto.
 * Es 0 si no está afecto a la actividad, si es un bien de inversión (se amortiza), si es la cuota de autónomos
 * (se computa aparte como `cuotaRETA`), si es una dieta pagada en efectivo o un kilometraje por tarifa (salvo que
 * se informe a mano un % de IRPF, p. ej. reembolsos a empleados).
 */
export function gastoDeducibleIRPF(g: GastoRecibido): number {
  if (!g.afecto_actividad || g.es_bien_inversion || g.categoria === "cuota_autonomo") return 0;
  if (esDietaEnEfectivo(g)) return 0;
  if (g.categoria === "kilometraje" && (g.deducible_irpf_pct === null || g.deducible_irpf_pct === undefined)) return 0;
  const autorepercutido = g.operacion === "intracomunitaria_roi" || g.operacion === "inversion_sujeto_pasivo";
  const cuotaIva = autorepercutido
    ? lineasAutorepercutidas(g).reduce((s, l) => s + l.cuota, 0)
    : ivasDeGasto(g).reduce((s, i) => s + aCentimos(i.cuota), 0);
  const ivaRecuperable = g.iva_deducible && g.tipo_documento === "factura_completa";
  const pctIva = Math.min(100, Math.max(0, g.deducible_pct));
  const pctIrpf = Math.min(100, Math.max(0, g.deducible_irpf_pct ?? g.deducible_pct));
  const base = aCentimos(g.base_imponible) + aCentimos(g.recargo_eq);
  const ivaRecuperado = ivaRecuperable ? Math.round((cuotaIva * pctIva) / 100) : 0;
  const ivaComoGasto = Math.max(0, Math.round((cuotaIva * pctIrpf) / 100) - ivaRecuperado);
  return deCentimos(Math.round((base * pctIrpf) / 100) + ivaComoGasto);
}

/** Gastos deducibles (sin RETA ni amortizaciones) del año hasta el trimestre. */
export function gastosAcumulados(gastos: GastoRecibido[], anio: number, trimestre: Trimestre = 4): number {
  let c = 0;
  for (const g of gastos) {
    if (!hastaTrimestre(g.fecha, anio, trimestre)) continue;
    c += aCentimos(gastoDeducibleIRPF(g));
  }
  return deCentimos(c);
}

/* ======================= Regla del 70 % ======================= */

/**
 * REGLA DEL 70 %: están exentos de presentar el 130 quienes en el año ANTERIOR tuvieron
 * ≥ 70 % de los ingresos profesionales con retención de IRPF.
 *   exento ⇔ conRetencion × 100 ≥ ingresosProfesionales × 70   (comparado en céntimos enteros)
 */
export function regla70(ingresosProfesionalesAnioAnterior: number, conRetencion: number): ResultadoRegla70 {
  const total = aCentimos(ingresosProfesionalesAnioAnterior);
  const ret = aCentimos(conRetencion);
  const exento = total > 0 && ret * 100 >= total * REGLA_70_PCT;
  const porcentaje = total > 0 ? Math.round((ret * 10000) / total) / 100 : 0;
  // (ret + x) ≥ 0,7 (total + x)  ⇒  x ≥ (70·total − 100·ret) / 30
  const falta = exento || total <= 0 ? 0 : Math.ceil((REGLA_70_PCT * total - 100 * ret) / (100 - REGLA_70_PCT));
  return {
    ingresosProfesionales: deCentimos(total),
    conRetencion: deCentimos(ret),
    porcentaje,
    exento,
    faltaParaExencion: deCentimos(falta),
  };
}

/** Ingresos profesionales de un año y la parte que llevó retención (línea con irpf_pct > 0). */
export function ingresosProfesionales(facturas: FacturaEmitida[], anio: number): { total: number; conRetencion: number } {
  let total = 0;
  let con = 0;
  for (const f of facturas) {
    if (anioDe(f.fecha) !== anio) continue;
    for (const l of f.lineas) {
      if (l.profesional === false) continue;
      const b = aCentimos(l.base);
      total += b;
      if (l.irpf_pct > 0) con += b;
    }
  }
  return { total: deCentimos(total), conRetencion: deCentimos(con) };
}

/**
 * Regla del 70 % para un ejercicio: `anterior` decide la exención de este año;
 * `actual` es el porcentaje en tiempo real del año en curso (determinará el año siguiente).
 */
export function regla70Ejercicio(facturas: FacturaEmitida[], anio: number): { anterior: ResultadoRegla70; actual: ResultadoRegla70 } {
  const ant = ingresosProfesionales(facturas, anio - 1);
  const act = ingresosProfesionales(facturas, anio);
  return { anterior: regla70(ant.total, ant.conRetencion), actual: regla70(act.total, act.conRetencion) };
}

/* ======================= Modelo 130 ======================= */

function dificilJustificacion(previoCent: number, activo: boolean, anio: number): number {
  if (!activo || previoCent <= 0) return 0;
  const { pct, max } = parametrosDificilJustificacion(anio);
  return Math.min(Math.round((previoCent * pct) / 100), max * 100);
}

/**
 * MODELO 130 (pago fraccionado, estimación directa), siempre ACUMULADO desde el 1 de enero:
 *   previo   = ingresos − gastos − cuota RETA − amortizaciones
 *   difícil  = 5 % × previo (máx. 2.000 €; 10 % y 3.000 € en 2026 por el RDL 43/2026) si se opta y previo > 0
 *   neto     = previo − difícil
 *   cuota    = 20 % × neto (0 si neto ≤ 0)
 *   resultado = cuota − retenciones soportadas − pagos de trimestres anteriores
 * Si el resultado es negativo se ingresa 0 y el exceso queda como arrastre informativo.
 * Si aplica la regla del 70 % no hay obligación de presentar (aIngresar = 0).
 */
export function modelo130(e: Entrada130): Modelo130 {
  const ingresos = aCentimos(e.ingresos);
  const gastosTot = aCentimos(e.gastos) + aCentimos(e.cuotaRETA) + aCentimos(e.amortizaciones);
  const previo = ingresos - gastosTot;
  const dificil = dificilJustificacion(previo, e.dificilJustificacion, e.anio);
  const neto = previo - dificil;
  const cuota20 = neto > 0 ? Math.round((neto * PAGO_FRACCIONADO_PCT) / 100) : 0;
  const bruto = cuota20 - aCentimos(e.retencionesSoportadas) - aCentimos(e.pagosPrevios);
  const teorico = Math.max(0, bruto);
  const exento = e.regla70?.exento === true;
  const minor = aCentimos(minoracion130(e.rendimientoNetoAnioAnterior));
  const aPagar = Math.max(0, teorico - minor);
  const avisos: string[] = [];
  if (e.rendimientoNetoAnioAnterior === undefined && !exento) {
    avisos.push(
      "No se ha indicado el rendimiento neto del año anterior: si fue de 12.000 € o menos tienes una minoración de 100/75/50/25 € en cada pago fraccionado (casilla 13). Indícalo para aplicarla.",
    );
  }
  if (minor > 0 && !exento) avisos.push(`Minoración de ${deCentimos(minor)} € aplicada por rendimientos netos del año anterior de 12.000 € o menos (casilla 13).`);
  if (e.anio >= 2027) {
    avisos.push(
      "Desde 2027 el RDL 43/2026 cambia el pago fraccionado (19 % si la cifra de negocios es inferior a 250.000 €, exoneración por devolución en la renta y cálculo alternativo): este cálculo aún usa el 20 %. Confírmalo con tu gestoría.",
    );
  }
  if (exento) {
    avisos.push(
      `Exento de presentar el modelo 130: el ${e.regla70?.porcentaje.toLocaleString("es-ES")} % de tus ingresos profesionales del año anterior llevó retención (regla del 70 %).`,
    );
  }
  if (e.regla70 && e.regla70.ingresosProfesionales === 0 && !exento) {
    avisos.push(
      "No constan ingresos profesionales del año anterior (¿primer año de actividad?): la exención por la regla del 70 % no se puede determinar con los datos de la app. Confírmalo con tu gestoría.",
    );
  }
  if (neto <= 0) avisos.push("El rendimiento neto acumulado es negativo o cero: no hay pago fraccionado.");
  if (bruto < 0) avisos.push("Las retenciones y pagos previos superan el 20 %: resultado 0 y el exceso se arrastra.");
  if (e.dificilJustificacion && dificil >= parametrosDificilJustificacion(e.anio).max * 100) {
    avisos.push(`Gastos de difícil justificación limitados al máximo de ${parametrosDificilJustificacion(e.anio).max.toLocaleString("es-ES")} €.`);
  }

  return {
    anio: e.anio,
    trimestre: e.trimestre,
    ingresos: deCentimos(ingresos),
    gastosTotales: deCentimos(gastosTot),
    rendimientoPrevio: deCentimos(previo),
    dificilJustificacion: deCentimos(dificil),
    rendimientoNeto: deCentimos(neto),
    cuota20: deCentimos(cuota20),
    retencionesSoportadas: r2(e.retencionesSoportadas),
    pagosPrevios: r2(e.pagosPrevios),
    resultadoBruto: deCentimos(bruto),
    aIngresarTeorico: deCentimos(teorico),
    minoracion: deCentimos(exento ? 0 : Math.min(minor, teorico)),
    aIngresar: exento ? 0 : deCentimos(aPagar),
    arrastre: bruto < 0 ? deCentimos(-bruto) : 0,
    exentoRegla70: exento,
    avisos,
  };
}

/* ======================= Modelo 100 (previsión) ======================= */

/** Aplica una escala progresiva por tramos a una base (en euros). */
export function aplicarEscala(base: number, escala: Tramo[]): number {
  if (base <= 0) return 0;
  let total = 0;
  for (const t of escala) {
    if (base <= t.desde) break;
    const hasta = t.hasta === null ? base : Math.min(base, t.hasta);
    total += ((hasta - t.desde) * t.tipo) / 100;
  }
  return r2(total);
}

/**
 * MODELO 100 — PREVISIÓN (ESTIMACIÓN) de la renta anual de un autónomo en directa simplificada:
 *   rendimiento neto = ingresos − gastos − RETA − amortizaciones − difícil justificación (5 %, máx. 2.000 €)
 *   base liquidable  = rendimiento neto − otras reducciones (≥ 0)
 *   cuota íntegra    = [escala estatal(base) − escala estatal(mínimo)] + [escala autonómica(base) − escala autonómica(mínimo)]
 *   resultado        = cuota íntegra − retenciones − pagos fraccionados   (positivo ingresar, negativo devolver)
 * No incluye deducciones, otras rentas ni circunstancias familiares más allá del mínimo indicado.
 */
export function modelo100(e: Entrada100): Modelo100 {
  const ingresos = aCentimos(e.ingresos);
  const gastosTot = aCentimos(e.gastos) + aCentimos(e.cuotaRETA) + aCentimos(e.amortizaciones);
  const previo = ingresos - gastosTot;
  const dificil = dificilJustificacion(previo, e.dificilJustificacion, e.anio);
  const neto = previo - dificil;
  const reducciones = aCentimos(Math.max(0, e.otrasReducciones ?? 0));
  const baseLiq = Math.max(0, neto - reducciones);
  const minimo = e.minimoPersonalFamiliar ?? MINIMO_PERSONAL;
  const estatal = e.escalaEstatal ?? ESCALA_ESTATAL_GENERAL;
  const autonomica = e.escalaAutonomica ?? ESCALA_AUTONOMICA_SUPLETORIA;
  const base = deCentimos(baseLiq);

  const cuotaEst = Math.max(0, aplicarEscala(base, estatal) - aplicarEscala(minimo, estatal));
  const cuotaAut = Math.max(0, aplicarEscala(base, autonomica) - aplicarEscala(minimo, autonomica));
  const integra = aCentimos(cuotaEst) + aCentimos(cuotaAut);
  const resultado = integra - aCentimos(e.retenciones) - aCentimos(e.pagosFraccionados);

  const avisos = [
    "ESTIMACIÓN orientativa: no incluye deducciones, otras rentas ni circunstancias personales. Revísala con tu gestoría.",
    "Escala autonómica supletoria: cada comunidad autónoma aprueba la suya.",
  ];
  if (neto < 0) avisos.push("Rendimiento neto negativo: sin cuota íntegra.");

  return {
    esEstimacion: true,
    anio: e.anio,
    ingresos: deCentimos(ingresos),
    gastosTotales: deCentimos(gastosTot),
    rendimientoPrevio: deCentimos(previo),
    dificilJustificacion: deCentimos(dificil),
    rendimientoNeto: deCentimos(neto),
    baseLiquidable: base,
    cuotaEstatal: cuotaEst,
    cuotaAutonomica: cuotaAut,
    cuotaIntegra: deCentimos(integra),
    retenciones: r2(e.retenciones),
    pagosFraccionados: r2(e.pagosFraccionados),
    resultado: deCentimos(resultado),
    tipoMedio: base > 0 ? Math.round((integra / 100 / base) * 10000) / 100 : 0,
    avisos,
  };
}
