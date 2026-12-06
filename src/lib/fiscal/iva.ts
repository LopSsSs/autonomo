import { r2 } from "@/lib/utils";
import type {
  DesgloseIVA,
  FacturaEmitida,
  GastoIVA,
  GastoRecibido,
  Modelo303,
  Periodo,
  ResultadoTipo,
} from "./types";
import { aCentimos, deCentimos, enTrimestre, porcentaje } from "./util";

/** Tipos de IVA vigentes en España (península y Baleares). */
export const TIPOS_IVA = [21, 10, 4, 0] as const;

/** Recargo de equivalencia asociado a cada tipo de IVA. */
export const RECARGO_POR_TIPO: Record<number, number> = { 21: 5.2, 10: 1.4, 4: 0.5, 0: 0 };

type Acumulador = { base: number; cuota: number; baseRecargo: number; cuotaRecargo: number };
const nuevoAcc = (): Acumulador => ({ base: 0, cuota: 0, baseRecargo: 0, cuotaRecargo: 0 });

function aDesglose(mapa: Map<number, Acumulador>): DesgloseIVA[] {
  return [...mapa.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([tipo, a]) => ({
      tipo,
      base: deCentimos(a.base),
      cuota: deCentimos(a.cuota),
      baseRecargo: deCentimos(a.baseRecargo),
      cuotaRecargo: deCentimos(a.cuotaRecargo),
    }));
}

function acc(mapa: Map<number, Acumulador>, tipo: number): Acumulador {
  let a = mapa.get(tipo);
  if (!a) {
    a = nuevoAcc();
    mapa.set(tipo, a);
  }
  return a;
}

function tipoMasCercano(pct: number): number {
  return TIPOS_IVA.reduce((mejor, t) => (Math.abs(t - pct) < Math.abs(mejor - pct) ? t : mejor), 21 as number);
}

/** Desglose por tipo de un gasto; si no hay filas en gastos_iva se deduce de base y cuota. */
export function ivasDeGasto(g: GastoRecibido): GastoIVA[] {
  if (g.ivas.length > 0) return g.ivas;
  if (g.base_imponible === 0 && g.cuota_iva === 0) return [];
  const pct = g.base_imponible !== 0 ? (g.cuota_iva / g.base_imponible) * 100 : 0;
  return [{ iva_pct: tipoMasCercano(pct), base: g.base_imponible, cuota: g.cuota_iva }];
}

const esAutorepercutido = (g: GastoRecibido) =>
  g.operacion === "intracomunitaria_roi" || g.operacion === "inversion_sujeto_pasivo";

/** Dieta pagada en efectivo: ni IRPF (art. 30.2.5.ª c LIRPF) ni IVA (art. 96.Uno.6.º LIVA). */
export const esDietaEnEfectivo = (g: GastoRecibido) => g.categoria === "dietas" && g.metodo_pago === "efectivo";

/** Cuotas (céntimos) que el autónomo se autorrepercute en un gasto ROI/ISP; sin tipo informado se aplica el 21 %. */
export function lineasAutorepercutidas(g: GastoRecibido): { base: number; cuota: number }[] {
  const lineas = ivasDeGasto(g);
  const aut = lineas.length > 0 ? lineas : [{ iva_pct: 0, base: g.base_imponible, cuota: 0 }];
  return aut.map((l) => ({ base: l.base, cuota: aCentimos(porcentaje(l.base, l.iva_pct > 0 ? l.iva_pct : 21)) }));
}

/** Importe (céntimos) desde el que un bien se declara como bien de inversión en IVA (art. 108.Dos LIVA). */
const MINIMO_BIEN_INVERSION_IVA = 300506;
const esBienInversionIva = (g: GastoRecibido) => g.es_bien_inversion && aCentimos(g.base_imponible) >= MINIMO_BIEN_INVERSION_IVA;

/** Fusiona los desgloses de varios trimestres (usado por el 390). */
export function fusionarDesgloses(listas: DesgloseIVA[][]): DesgloseIVA[] {
  const m = new Map<number, Acumulador>();
  for (const lista of listas) {
    for (const d of lista) {
      const a = acc(m, d.tipo);
      a.base += aCentimos(d.base);
      a.cuota += aCentimos(d.cuota);
      a.baseRecargo += aCentimos(d.baseRecargo);
      a.cuotaRecargo += aCentimos(d.cuotaRecargo);
    }
  }
  return aDesglose(m);
}

/**
 * MODELO 303 (IVA trimestral).
 *
 *   repercutido = Σ cuota_iva (por tipo 21/10/4/0) + Σ recargo de equivalencia + autorrepercusión ROI/ISP
 *   soportado   = Σ cuota_iva × deducible_pct/100, SOLO si factura completa ∧ iva_deducible ∧ afecto_actividad
 *   resultadoPrevio = repercutido − soportado
 *   si resultadoPrevio > 0 → se compensan cuotas de trimestres anteriores hasta agotarlas
 *   si resultadoPrevio < 0 → "a compensar"
 *   en el 4T con saldo negativo → "a devolver" salvo que se elija compensar; un saldo solo arrastrado, si se pide (art. 115.Uno LIVA)
 *
 * Los tickets simplificados NUNCA deducen IVA. Las rectificativas restan (importes negativos).
 * Si se pasa `periodo`, se filtran facturas y gastos a ese trimestre (útil para encadenar los 4).
 */
/** Qué hacer con un saldo negativo del 4T: pedir su devolución o dejarlo a compensar en el año siguiente (art. 99.Cinco LIVA). */
export interface Opciones303 {
  saldo4T?: "devolver" | "compensar";
}

export function modelo303(
  facturas: FacturaEmitida[],
  gastos: GastoRecibido[],
  cuotasACompensar = 0,
  periodo?: Periodo,
  opciones: Opciones303 = {},
): Modelo303 {
  const facts = periodo ? facturas.filter((f) => enTrimestre(f.fecha, periodo.anio, periodo.trimestre)) : facturas;
  const gts = periodo ? gastos.filter((g) => enTrimestre(g.fecha, periodo.anio, periodo.trimestre)) : gastos;

  /* ---- IVA repercutido ---- */
  const rep = new Map<number, Acumulador>();
  const esp = { exentas: 0, noSujetas: 0, entregasIntracomunitarias: 0, inversionSujetoPasivo: 0 };
  for (const f of facts) {
    for (const l of f.lineas) {
      const base = aCentimos(l.base);
      if (l.exento || l.tipo_operacion === "exento") esp.exentas += base;
      else if (l.tipo_operacion === "no_sujeto") esp.noSujetas += base;
      else if (l.tipo_operacion === "intracomunitaria_roi") esp.entregasIntracomunitarias += base;
      else if (l.tipo_operacion === "inversion_sujeto_pasivo") esp.inversionSujetoPasivo += base;
      else {
        const a = acc(rep, l.iva_pct);
        a.base += base;
        a.cuota += aCentimos(l.cuota_iva);
        if (aCentimos(l.cuota_recargo) !== 0 || (l.recargo_eq_pct ?? 0) > 0) {
          a.baseRecargo += base;
          a.cuotaRecargo += aCentimos(l.cuota_recargo);
        }
      }
    }
  }
  const repPorTipo = aDesglose(rep);
  const repBase = repPorTipo.reduce((s, d) => s + aCentimos(d.base), 0);
  const repCuota = repPorTipo.reduce((s, d) => s + aCentimos(d.cuota), 0);
  const repRecargo = repPorTipo.reduce((s, d) => s + aCentimos(d.cuotaRecargo), 0);

  /* ---- IVA soportado deducible ---- */
  const sop = new Map<number, Acumulador>();
  let cuotaBI = 0;
  let autoBase = 0;
  let autoCuota = 0;
  let autoDeducible = 0;
  let autoBaseDeducible = 0;
  const noDed = { tickets: 0, noAfecto: 0, sinDerecho: 0, parcial: 0 };

  for (const g of gts) {
    const pct = Math.min(100, Math.max(0, g.deducible_pct));

    if (esAutorepercutido(g)) {
      // El proveedor no repercute IVA: el propio autónomo lo devenga y (si procede) lo deduce.
      // Se recorren TODAS las líneas de IVA del gasto; si la línea no trae tipo (el proveedor no repercute), se aplica el 21 %.
      for (const linea of lineasAutorepercutidas(g)) {
        const cuota = linea.cuota;
        autoBase += aCentimos(linea.base);
        autoCuota += cuota;
        if (g.iva_deducible && g.afecto_actividad && g.tipo_documento === "factura_completa" && !esDietaEnEfectivo(g)) {
          const ded = aCentimos(porcentaje(deCentimos(cuota), pct));
          autoDeducible += ded;
          autoBaseDeducible += aCentimos(r2((linea.base * pct) / 100));
          noDed.parcial += cuota - ded;
          if (esBienInversionIva(g)) cuotaBI += ded;
        } else {
          noDed.sinDerecho += cuota;
        }
      }
      continue;
    }

    for (const iva of ivasDeGasto(g)) {
      const cuota = aCentimos(iva.cuota);
      if (cuota === 0 && aCentimos(iva.base) === 0) continue;
      if (g.tipo_documento === "ticket_simplificado") {
        noDed.tickets += cuota;
      } else if (!g.afecto_actividad) {
        noDed.noAfecto += cuota;
      } else if (!g.iva_deducible || g.tipo_documento !== "factura_completa" || esDietaEnEfectivo(g)) {
        noDed.sinDerecho += cuota;
      } else {
        const base = aCentimos(r2((deCentimos(aCentimos(iva.base)) * pct) / 100));
        const ded = aCentimos(r2((deCentimos(cuota) * pct) / 100));
        const a = acc(sop, iva.iva_pct);
        a.base += base;
        a.cuota += ded;
        noDed.parcial += cuota - ded;
        if (esBienInversionIva(g)) cuotaBI += ded;
      }
    }
  }
  const sopPorTipo = aDesglose(sop);
  const sopBase = sopPorTipo.reduce((s, d) => s + aCentimos(d.base), 0);
  const sopCuotaOrd = sopPorTipo.reduce((s, d) => s + aCentimos(d.cuota), 0);

  /* ---- Resultado ---- */
  const repTotal = repCuota + repRecargo + autoCuota;
  const sopTotal = sopCuotaOrd + autoDeducible;
  const previo = repTotal - sopTotal;
  const comp = aCentimos(Math.max(0, cuotasACompensar));
  const avisos: string[] = [];

  let aplicada = 0;
  let resultado = previo;
  let pendientes = comp;
  let tipo: ResultadoTipo;

  if (previo > 0) {
    aplicada = Math.min(comp, previo);
    resultado = previo - aplicada;
    pendientes = comp - aplicada;
    tipo = resultado > 0 ? "a_ingresar" : "cero";
  } else {
    pendientes = comp - previo;
    tipo = previo < 0 ? "a_compensar" : "cero";
  }

  if (periodo?.trimestre === 4 && pendientes > 0) {
    // Por defecto se devuelve el saldo de un 4T negativo. Un saldo solo arrastrado se devuelve si se pide expresamente.
    if ((opciones.saldo4T ?? (previo < 0 ? "devolver" : "compensar")) === "devolver") {
      resultado = -pendientes;
      pendientes = 0;
      tipo = "a_devolver";
      avisos.push("4T con saldo a tu favor: se calcula como devolución. Si vas a dejarlo a compensar en el año siguiente, indícaselo a tu gestoría.");
    } else {
      avisos.push(`4T: quedan ${r2(deCentimos(pendientes))} € a tu favor que pasan a compensarse el año siguiente (en este 4T también puedes pedir su devolución).`);
    }
  }
  if (noDed.tickets > 0) {
    avisos.push(`${r2(deCentimos(noDed.tickets))} € de IVA en tickets simplificados no son deducibles (solo factura completa con NIF).`);
  }
  if (noDed.noAfecto > 0) avisos.push(`${r2(deCentimos(noDed.noAfecto))} € de IVA de gastos no afectos a la actividad no se deducen.`);
  if (autoCuota > 0) avisos.push("Hay operaciones con inversión del sujeto pasivo / ROI: el IVA se autorrepercute y se deduce en el mismo periodo.");

  return {
    periodo: periodo ?? null,
    repercutido: {
      porTipo: repPorTipo,
      base: deCentimos(repBase),
      cuota: deCentimos(repCuota),
      recargo: deCentimos(repRecargo),
      total: deCentimos(repTotal),
    },
    autorepercusion: { base: deCentimos(autoBase), cuota: deCentimos(autoCuota), cuotaDeducible: deCentimos(autoDeducible) },
    soportado: { porTipo: sopPorTipo, base: deCentimos(sopBase + autoBaseDeducible), cuota: deCentimos(sopTotal), cuotaBienesInversion: deCentimos(cuotaBI) },
    noDeducible: {
      tickets: deCentimos(noDed.tickets),
      noAfecto: deCentimos(noDed.noAfecto),
      sinDerecho: deCentimos(noDed.sinDerecho),
      parcial: deCentimos(noDed.parcial),
    },
    operacionesEspeciales: {
      exentas: deCentimos(esp.exentas),
      noSujetas: deCentimos(esp.noSujetas),
      entregasIntracomunitarias: deCentimos(esp.entregasIntracomunitarias),
      inversionSujetoPasivo: deCentimos(esp.inversionSujetoPasivo),
    },
    resultadoPrevio: deCentimos(previo),
    compensacionAplicada: deCentimos(aplicada),
    resultado: deCentimos(resultado),
    tipoResultado: tipo,
    cuotasPendientes: deCentimos(pendientes),
    avisos,
  };
}
