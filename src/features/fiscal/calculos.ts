/**
 * Cálculos fiscales de la pantalla: encadenan trimestres y reúnen en un solo objeto todo lo que
 * muestran las pestañas. PURO (sin Supabase ni React) y apoyado en el motor `@/lib/fiscal`.
 */
import type { BienLibro, FacturaLibro } from "@/lib/export";
import {
  aplicarSustituciones,
  amortizacionEjercicio,
  gastosAcumulados,
  hastaTrimestre,
  ingresosAcumulados,
  modelo100,
  modelo111,
  modelo115,
  modelo130,
  modelo180,
  modelo190,
  modelo347,
  modelo349,
  modelo390,
  ingresosProfesionales,
  regla70,
  regla70Ejercicio,
  retencionesAcumuladas,
  type GastoRecibido,
  type Modelo100,
  type Modelo111,
  type Modelo115,
  type Modelo130,
  type Modelo180,
  type Modelo190,
  type Modelo303,
  type Modelo347,
  type Modelo349,
  type Modelo390,
  type ResultadoRegla70,
  type Trimestre,
} from "@/lib/fiscal";
import { aCentimos, deCentimos } from "@/lib/fiscal/util";

export interface GastoConArchivo extends GastoRecibido {
  /** Ruta del justificante en el bucket `tickets`. */
  archivo_path: string | null;
}

export interface CuotaFila {
  /** Primer día del mes (YYYY-MM-DD). */
  periodo: string;
  importe: number;
}

export interface DatosFiscales {
  /** Facturas y rectificativas emitidas del año seleccionado y de los cuatro anteriores. */
  facturas: FacturaLibro[];
  /** Gastos validados del año seleccionado y de los cuatro anteriores. */
  gastos: GastoConArchivo[];
  bienes: BienLibro[];
  /** Cuotas de autónomo del año seleccionado. */
  cuotas: CuotaFila[];
}

export interface PerfilCalculo {
  autonomo: boolean;
  /** Estimación directa simplificada (permite el 5 % de difícil justificación). */
  directaSimplificada: boolean;
  dificilJustificacion: boolean;
  cuotaMensualReta: number;
  /** Alta en la actividad (YYYY-MM-DD). */
  fechaAltaActividad?: string | null;
}

export type OrigenRETA = "cuotas" | "gastos" | "perfil" | "ninguna";

export interface ResultadoFiscal {
  anio: number;
  trimestre: Trimestre;
  modelo303: Modelo303;
  /** Cuotas de IVA a compensar que llegan del ejercicio anterior. */
  pendienteAnioAnterior: number;
  modelo130: Modelo130 | null;
  pagosPrevios130: number;
  cuotaRETA: number;
  origenRETA: OrigenRETA;
  amortizaciones: number;
  regla70: { anterior: ResultadoRegla70; actual: ResultadoRegla70 };
  modelo111: Modelo111;
  modelo115: Modelo115;
  modelo390: Modelo390;
  modelo347: Modelo347;
  /** Resúmenes anuales de retenciones (ejercicio completo, se presentan en enero del año siguiente). */
  modelo190: Modelo190;
  modelo180: Modelo180;
  /** Operaciones intracomunitarias del trimestre. */
  modelo349: Modelo349;
  modelo100: Modelo100 | null;
  avisos: string[];
}

export interface OpcionesCalculo {
  /** Sustituye los pagos previos del 130 calculados automáticamente (si el usuario ingresó otra cifra). */
  pagosPrevios130?: number | null;
  /** Saldo negativo del 4T de IVA: pedir la devolución (por defecto) o dejarlo a compensar el año siguiente. */
  saldo4T?: "devolver" | "compensar";
  /** Rendimiento neto de actividades económicas del año anterior (de tu IRPF) para la minoración del 130. */
  rendimientoNetoAnioAnterior?: number | null;
}

const TRIMESTRES: Trimestre[] = [1, 2, 3, 4];

/** Cuota de autónomos acumulada hasta el trimestre, con su origen. */
export function cuotaRETAAcumulada(
  datos: Pick<DatosFiscales, "cuotas" | "gastos">,
  perfil: PerfilCalculo,
  anio: number,
  trimestre: Trimestre,
): { importe: number; origen: OrigenRETA } {
  const hastaMes = trimestre * 3;
  const delPeriodo = datos.cuotas.filter((c) => {
    const [y, m] = c.periodo.split("-").map(Number);
    return y === anio && (m ?? 13) <= hastaMes;
  });
  if (datos.cuotas.some((c) => c.periodo.startsWith(`${anio}-`))) {
    return { importe: deCentimos(delPeriodo.reduce((s, c) => s + aCentimos(c.importe), 0)), origen: "cuotas" };
  }
  const gastosCuota = datos.gastos.filter((g) => g.categoria === "cuota_autonomo" && g.afecto_actividad && hastaTrimestre(g.fecha, anio, trimestre));
  if (gastosCuota.length > 0) {
    return { importe: deCentimos(gastosCuota.reduce((s, g) => s + aCentimos(g.base_imponible), 0)), origen: "gastos" };
  }
  if (perfil.cuotaMensualReta > 0) {
    // La estimación solo cuenta desde el mes del alta.
    const alta = perfil.fechaAltaActividad ?? "";
    const altaAnio = alta ? Number(alta.slice(0, 4)) : 0;
    const desdeMes = altaAnio === anio ? Number(alta.slice(5, 7)) : 1;
    const meses = altaAnio > anio ? 0 : Math.max(0, hastaMes - desdeMes + 1);
    return { importe: deCentimos(aCentimos(perfil.cuotaMensualReta) * meses), origen: "perfil" };
  }
  return { importe: 0, origen: "ninguna" };
}

/** Cuotas de IVA a compensar que llegan a `anio`, encadenando los cuatro ejercicios anteriores (plazo de caducidad). */
function pendienteDeAniosAnteriores(facturas: FacturaLibro[], gastos: GastoRecibido[], anio: number, opciones: Pick<OpcionesCalculo, "saldo4T">): number {
  let pendiente = 0;
  for (let y = anio - 4; y < anio; y++) pendiente = modelo390(facturas, gastos, y, pendiente, { saldo4T: opciones.saldo4T }).pendienteCompensar;
  return pendiente;
}

export function calcularFiscal(
  datos: DatosFiscales,
  perfil: PerfilCalculo,
  anio: number,
  trimestre: Trimestre,
  opciones: OpcionesCalculo = {},
): ResultadoFiscal {
  const { gastos, bienes } = datos;
  // Las rectificativas por sustitución llevan los importes finales: se restan los de la factura original para no duplicar.
  const { facturas, sinOriginal } = aplicarSustituciones(datos.facturas);
  const avisos: string[] = [];
  if (sinOriginal.length > 0) {
    avisos.push(`Rectificativa(s) por sustitución sin la factura original entre los datos (${sinOriginal.join(", ")}): sus importes se suman sin restar la original. Revísalas.`);
  }
  const op303 = { saldo4T: opciones.saldo4T };

  /* ---- IVA: cadena de 303 con compensación entre trimestres ---- */
  const pendienteAnioAnterior = pendienteDeAniosAnteriores(facturas, gastos, anio, op303);
  const m390 = modelo390(facturas, gastos, anio, pendienteAnioAnterior, op303);
  const m303 = m390.trimestres[trimestre - 1]!;

  /* ---- Regla del 70 % ---- */
  const r70 = regla70Ejercicio(facturas, anio);
  // El año del alta se mira lo facturado en el propio periodo (art. 109 RIRPF). La exención solo alcanza a la actividad
  // profesional: si además hay ingresos empresariales no se aplica y se avisa.
  const esAnioDeAlta = perfil.fechaAltaActividad?.startsWith(`${anio}-`) === true;
  const hayEmpresarial = facturas.some((f) => f.fecha.startsWith(`${anio}-`) && f.lineas.some((l) => l.profesional === false));
  const regla70De = (t: Trimestre): ResultadoRegla70 => {
    let r = r70.anterior;
    if (esAnioDeAlta) {
      const p = ingresosProfesionales(facturas.filter((f) => hastaTrimestre(f.fecha, anio, t)), anio);
      r = regla70(p.total, p.conRetencion);
    }
    return hayEmpresarial ? { ...r, exento: false } : r;
  };
  const r70Periodo = regla70De(trimestre);
  if (esAnioDeAlta && r70Periodo.exento) avisos.push("Año de alta: la exención del 130 (regla del 70 %) se calcula con lo facturado en el propio periodo.");
  if (hayEmpresarial && (esAnioDeAlta || r70.anterior.exento)) {
    avisos.push("Tienes ingresos empresariales además de profesionales: la exención del 70 % no se aplica automáticamente. Confirma el 130 con tu gestoría.");
  }

  /* ---- IRPF: cadena de modelos 130 (acumulados) ---- */
  const retaT = (t: Trimestre) => cuotaRETAAcumulada(datos, perfil, anio, t);
  const dificil = perfil.directaSimplificada && perfil.dificilJustificacion;
  const construir130 = (t: Trimestre, pagos: number): Modelo130 =>
    modelo130({
      anio,
      trimestre: t,
      ingresos: ingresosAcumulados(facturas, anio, t),
      gastos: gastosAcumulados(gastos, anio, t),
      cuotaRETA: retaT(t).importe,
      amortizaciones: amortizacionEjercicio(bienes, anio, t * 3),
      retencionesSoportadas: retencionesAcumuladas(facturas, anio, t),
      pagosPrevios: pagos,
      dificilJustificacion: dificil,
      regla70: regla70De(t),
      rendimientoNetoAnioAnterior: opciones.rendimientoNetoAnioAnterior,
    });

  let m130: Modelo130 | null = null;
  let pagosPrevios130 = 0;
  let pagadoAnio = 0;
  if (perfil.autonomo) {
    // `acumulado` = casilla 05 del 130 (pagos positivos de trimestres anteriores ANTES de la minoración de la casilla 13,
    // que se aplica de nuevo en cada trimestre); `pagado` = lo realmente ingresado, para el modelo 100.
    let acumulado = 0;
    let pagado = 0;
    for (const t of TRIMESTRES) {
      const usar = t === trimestre && opciones.pagosPrevios130 != null ? opciones.pagosPrevios130 : acumulado;
      const m = construir130(t, usar);
      if (t === trimestre) {
        m130 = m;
        pagosPrevios130 = usar;
      }
      acumulado = deCentimos(aCentimos(acumulado) + (m.exentoRegla70 ? 0 : aCentimos(m.aIngresarTeorico)));
      pagado = deCentimos(aCentimos(pagado) + aCentimos(m.aIngresar));
    }
    pagadoAnio = pagado;
  }

  /* ---- Modelo 100 (previsión anual) ---- */
  const retaAnio = retaT(4);
  const amortAnio = amortizacionEjercicio(bienes, anio);
  const m100: Modelo100 | null = perfil.autonomo
    ? modelo100({
        anio,
        ingresos: ingresosAcumulados(facturas, anio),
        gastos: gastosAcumulados(gastos, anio),
        cuotaRETA: retaAnio.importe,
        amortizaciones: amortAnio,
        dificilJustificacion: dificil,
        retenciones: retencionesAcumuladas(facturas, anio),
        pagosFraccionados: pagadoAnio,
      })
    : null;

  const reta = retaT(trimestre);
  if (perfil.autonomo && reta.origen === "ninguna") avisos.push("No hay cuotas de autónomo registradas: el rendimiento del 130 no descuenta la cuota de la Seguridad Social.");
  if (perfil.autonomo && reta.origen === "perfil") avisos.push("La cuota de autónomo se estima con la cuota mensual del perfil fiscal (no hay cuotas registradas este año).");
  if (perfil.autonomo && reta.origen === "gastos") avisos.push("La cuota de autónomo se toma de los gastos de la categoría «Cuota de autónomo».");

  return {
    anio,
    trimestre,
    modelo303: m303,
    pendienteAnioAnterior,
    modelo130: m130,
    pagosPrevios130,
    cuotaRETA: reta.importe,
    origenRETA: reta.origen,
    amortizaciones: amortizacionEjercicio(bienes, anio, trimestre * 3),
    regla70: { ...r70, anterior: r70Periodo },
    modelo111: modelo111(gastos, { anio, trimestre }),
    modelo115: modelo115(gastos, { anio, trimestre }),
    modelo390: m390,
    modelo347: modelo347(facturas, gastos, anio),
    modelo190: modelo190(gastos, anio),
    modelo180: modelo180(gastos, anio),
    modelo349: modelo349(facturas, gastos, { anio, trimestre }),
    modelo100: m100,
    avisos,
  };
}

/** Alerta del 347 tal como la pinta el panel. */
export type AlertaPanel347 = { origen: "ventas" | "compras"; nif: string; nombre: string | null; acumulado: number; umbral: number; supera: boolean; cerca: boolean };

/**
 * IVA del trimestre y alertas del 347 para el PANEL con el MISMO motor y los mismos datos que /fiscal
 * (fuente única de verdad: cuota autorrepercutida ISP/ROI en el 303; sin alquileres del 180 ni entregas del 349 en el 347).
 * Antes el panel usaba la RPC modelo_303 y la vista v_alerta_347, que no aplicaban esas reglas y descuadraban.
 */
export function resumenPanelFiscal(datos: DatosFiscales, anio: number, trimestre: Trimestre, opciones: Pick<OpcionesCalculo, "saldo4T"> = {}): { iva303: number; alertas347: AlertaPanel347[] } {
  const { facturas } = aplicarSustituciones(datos.facturas);
  const pendienteAnterior = pendienteDeAniosAnteriores(facturas, datos.gastos, anio, opciones);
  const m303 = modelo390(facturas, datos.gastos, anio, pendienteAnterior, opciones).trimestres[trimestre - 1];
  const m347 = modelo347(facturas, datos.gastos, anio);
  const alertas347 = [...m347.declarables, ...m347.sinNif, ...m347.alertas].map((o) => ({
    origen: o.clave === "B" ? ("ventas" as const) : ("compras" as const),
    nif: o.nif,
    nombre: o.nombre,
    acumulado: o.total,
    umbral: m347.umbral,
    supera: o.estado === "supera",
    cerca: o.estado !== "por_debajo",
  }));
  return { iva303: m303?.resultado ?? 0, alertas347 };
}
