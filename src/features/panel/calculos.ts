/** Agregaciones puras del panel (sin acceso a datos, fáciles de probar). */
import { r2 } from "@/lib/utils";

export type FilaIngreso = { fecha_emision: string | null; base_imponible: number | string | null };
export type FilaGasto = {
  fecha: string;
  base_imponible: number | string | null;
  deducible_pct: number | string | null;
  afecto_actividad?: boolean | null;
  categoria?: string | null;
};
export type FilaCuota = { periodo: string; importe: number | string | null; pagada: boolean | null };

const n = (v: number | string | null | undefined) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

/** Mes 0–11 de una fecha ISO ("2026-03-14" → 2) o -1 si el año no coincide. */
export function mesDelAnio(fechaIso: string | null | undefined, anio: number): number {
  if (!fechaIso || Number(fechaIso.slice(0, 4)) !== anio) return -1;
  const m = Number(fechaIso.slice(5, 7)) - 1;
  return m >= 0 && m < 12 ? m : -1;
}

/** Base imponible emitida por mes (facturas + rectificativas; estas últimas restan si vienen en negativo). */
export function ingresosPorMes(filas: FilaIngreso[], anio: number): number[] {
  const meses = Array<number>(12).fill(0);
  for (const f of filas) {
    const m = mesDelAnio(f.fecha_emision, anio);
    if (m >= 0) meses[m] += n(f.base_imponible);
  }
  return meses.map(r2);
}

/**
 * Gastos deducibles por mes = base × deducible_pct (solo gastos afectos a la actividad).
 * Las cuotas de autónomos registradas y pagadas en `cuotas_autonomo` se suman por su periodo; si existen,
 * se ignoran los gastos de categoría `cuota_autonomo` para no contarlas dos veces.
 */
export function gastosDeduciblesPorMes(gastos: FilaGasto[], cuotas: FilaCuota[], anio: number): number[] {
  const meses = Array<number>(12).fill(0);
  const cuotasPagadas = cuotas.filter((c) => c.pagada && mesDelAnio(c.periodo, anio) >= 0);
  const usarTablaCuotas = cuotasPagadas.length > 0;
  for (const g of gastos) {
    if (g.afecto_actividad === false) continue;
    if (usarTablaCuotas && g.categoria === "cuota_autonomo") continue;
    const m = mesDelAnio(g.fecha, anio);
    if (m >= 0) meses[m] += (n(g.base_imponible) * n(g.deducible_pct)) / 100;
  }
  for (const c of cuotasPagadas) meses[mesDelAnio(c.periodo, anio)] += n(c.importe);
  return meses.map(r2);
}

/** Suma de los meses de un trimestre (1–4) o de todo el año (trim = 0). */
export function sumaPeriodo(meses: number[], trim: number): number {
  if (trim === 0) return r2(meses.reduce((a, b) => a + b, 0));
  const ini = (trim - 1) * 3;
  return r2(meses.slice(ini, ini + 3).reduce((a, b) => a + b, 0));
}

export const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;
