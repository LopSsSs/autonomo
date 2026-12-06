import { fusionarDesgloses, modelo303, type Opciones303 } from "./iva";
import type {
  ClaveOperacion347,
  EstadoUmbral347,
  FacturaEmitida,
  GastoRecibido,
  Modelo303,
  Modelo347,
  Modelo390,
  Operacion347,
  Trimestre,
} from "./types";
import { aCentimos, anioDe, deCentimos, normalizaNif, trimestreDe } from "./util";

/* ======================= Modelo 390 ======================= */

/**
 * MODELO 390 (resumen anual de IVA): encadena los cuatro 303 del año arrastrando las cuotas
 * a compensar de un trimestre al siguiente y consolida el desglose por tipos.
 *   resultadoAnual = Σ (repercutido − soportado) de los cuatro trimestres
 *   ingresadoTrimestres = Σ importes "a ingresar" de los 303
 * `cuotasPendientesAnioAnterior` son cuotas a compensar que vienen del ejercicio anterior.
 */
export function modelo390(
  facturas: FacturaEmitida[],
  gastos: GastoRecibido[],
  anio: number,
  cuotasPendientesAnioAnterior = 0,
  opciones: Opciones303 = {},
): Modelo390 {
  const trimestres: Modelo303[] = [];
  let pendientes = cuotasPendientesAnioAnterior;
  for (const t of [1, 2, 3, 4] as Trimestre[]) {
    const m = modelo303(facturas, gastos, pendientes, { anio, trimestre: t }, opciones);
    trimestres.push(m);
    pendientes = m.cuotasPendientes;
  }

  const suma = (f: (m: Modelo303) => number) => deCentimos(trimestres.reduce((s, m) => s + aCentimos(f(m)), 0));
  const esp = {
    exentas: suma((m) => m.operacionesEspeciales.exentas),
    noSujetas: suma((m) => m.operacionesEspeciales.noSujetas),
    entregasIntracomunitarias: suma((m) => m.operacionesEspeciales.entregasIntracomunitarias),
    inversionSujetoPasivo: suma((m) => m.operacionesEspeciales.inversionSujetoPasivo),
  };
  const baseRep = suma((m) => m.repercutido.base);

  return {
    anio,
    trimestres,
    repercutido: {
      porTipo: fusionarDesgloses(trimestres.map((m) => m.repercutido.porTipo)),
      base: baseRep,
      cuota: suma((m) => m.repercutido.cuota),
      recargo: suma((m) => m.repercutido.recargo),
      total: suma((m) => m.repercutido.total),
    },
    soportado: {
      porTipo: fusionarDesgloses(trimestres.map((m) => m.soportado.porTipo)),
      base: suma((m) => m.soportado.base),
      cuota: suma((m) => m.soportado.cuota),
      cuotaBienesInversion: suma((m) => m.soportado.cuotaBienesInversion),
    },
    operacionesEspeciales: esp,
    volumenOperaciones: deCentimos(
      aCentimos(baseRep) +
        aCentimos(esp.exentas) +
        aCentimos(esp.noSujetas) +
        aCentimos(esp.entregasIntracomunitarias) +
        aCentimos(esp.inversionSujetoPasivo),
    ),
    ingresadoTrimestres: suma((m) => (m.tipoResultado === "a_ingresar" ? m.resultado : 0)),
    resultadoAnual: suma((m) => m.resultadoPrevio),
    pendienteCompensar: trimestres[3]?.cuotasPendientes ?? 0,
  };
}

/* ======================= Modelo 347 ======================= */

/** Umbral anual por tercero del modelo 347 (IVA incluido). */
export const UMBRAL_347 = 3005.06;
/** Porcentaje del umbral a partir del cual se avisa de forma preventiva. */
export const ALERTA_347_PCT = 80;

const UMBRAL_C = Math.round(UMBRAL_347 * 100);

export function estadoUmbral347(total: number, inclusivo = false): EstadoUmbral347 {
  // En valor absoluto: un saldo neto de devoluciones que supere el umbral también se declara.
  const c = Math.abs(aCentimos(total));
  if (inclusivo ? c >= UMBRAL_C : c > UMBRAL_C) return "supera";
  if (c * 100 >= UMBRAL_C * ALERTA_347_PCT) return "cerca";
  return "por_debajo";
}

type Acc347 = { clave: ClaveOperacion347; nif: string; nombre: string; t: [number, number, number, number] };

/**
 * MODELO 347 (operaciones con terceros que superen 3.005,06 € anuales, IVA incluido):
 *   · clave B (ventas): Σ (base + IVA + recargo) de facturas y rectificativas emitidas; sin retención de IRPF.
 *   · clave A (compras): Σ (base + IVA + recargo) de los gastos validados afectos a la actividad; sin cuotas de autónomo
 *     ni impuestos y tasas (art. 33.2.a y b RD 1065/2007).
 * Se excluyen: alquileres con retención (van en el modelo 180), compras con retención a profesionales o trabajadores
 * (van en el modelo 190) y entregas/adquisiciones intracomunitarias (modelo 349) — art. 33.2.i RD 1065/2007.
 * Las ventas propias con retención NO se excluyen: es el cliente quien las declara en su 190 y su 347 es otra declaración;
 * conviene que la gestoría confirme este criterio.
 * Desglose trimestral t1..t4 por fecha de la operación. `inclusivo` (por defecto false: la norma dice "superen" 3.005,06 €) declara
 * también cuando el importe es exactamente 3.005,06 €.
 */
export function modelo347(
  facturas: FacturaEmitida[],
  gastos: GastoRecibido[],
  anio: number,
  opciones: { inclusivo?: boolean } = {},
): Modelo347 {
  const inclusivo = opciones.inclusivo ?? false;
  const mapa = new Map<string, Acc347>();

  const sumar = (clave: ClaveOperacion347, nifBruto: string | null, nombre: string | null, fecha: string, importe: number) => {
    if (anioDe(fecha) !== anio) return;
    const nif = normalizaNif(nifBruto);
    const nom = (nombre ?? "").trim();
    const k = `${clave}|${nif || `sin-nif:${nom.toLowerCase()}`}`;
    let a = mapa.get(k);
    if (!a) {
      a = { clave, nif, nombre: nom, t: [0, 0, 0, 0] };
      mapa.set(k, a);
    }
    if (!a.nombre && nom) a.nombre = nom;
    a.t[trimestreDe(fecha) - 1]! += aCentimos(importe);
  };

  for (const f of facturas) {
    let importe = 0;
    for (const l of f.lineas) {
      if (l.tipo_operacion === "intracomunitaria_roi") continue;
      importe += aCentimos(l.base) + aCentimos(l.cuota_iva) + aCentimos(l.cuota_recargo);
    }
    sumar("B", f.receptor_nif, f.receptor_nombre, f.fecha, deCentimos(importe));
  }
  for (const g of gastos) {
    if (g.tipo_retencion !== "ninguna" || g.operacion === "intracomunitaria_roi") continue;
    if (!g.afecto_actividad || g.categoria === "cuota_autonomo" || g.categoria === "impuestos_tasas") continue;
    const importe = aCentimos(g.base_imponible) + aCentimos(g.cuota_iva) + aCentimos(g.recargo_eq);
    sumar("A", g.proveedor_nif, g.proveedor_nombre, g.fecha, deCentimos(importe));
  }

  const declarables: Operacion347[] = [];
  const alertas: Operacion347[] = [];
  const sinNif: Operacion347[] = [];
  for (const a of mapa.values()) {
    const total = a.t[0] + a.t[1] + a.t[2] + a.t[3];
    const totalEur = deCentimos(total);
    const estado = estadoUmbral347(totalEur, inclusivo);
    const op: Operacion347 = {
      clave: a.clave,
      nif: a.nif,
      nombre: a.nombre || "(sin nombre)",
      t1: deCentimos(a.t[0]),
      t2: deCentimos(a.t[1]),
      t3: deCentimos(a.t[2]),
      t4: deCentimos(a.t[3]),
      total: totalEur,
      estado,
    };
    if (estado === "supera") (a.nif ? declarables : sinNif).push(op);
    else if (estado === "cerca") alertas.push(op);
  }
  const porTotal = (x: Operacion347, y: Operacion347) => y.total - x.total;
  declarables.sort(porTotal);
  alertas.sort(porTotal);
  sinNif.sort(porTotal);
  return { anio, umbral: UMBRAL_347, declarables, alertas, sinNif };
}
