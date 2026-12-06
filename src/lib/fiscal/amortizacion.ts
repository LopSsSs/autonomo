import type { BienInversion, FilaAmortizacion } from "./types";
import { aCentimos, deCentimos, partesFecha } from "./util";

/** Bienes de hasta este valor pueden deducirse de una vez (libertad de amortización, art. 12.3.e LIS); los demás se amortizan. */
export const LIMITE_LIBRE_AMORTIZACION = 300;

/** Importe a partir del cual un bien es de inversión (IVA y amortización), salvo que su vida útil supere 1 año. */
export const UMBRAL_BIEN_INVERSION = 3005.06;

/** Bien de inversión: valor > 3.005,06 € o vida útil > 1 año. */
export function esBienDeInversion(valorAdquisicion: number, vidaUtilAnios: number): boolean {
  return aCentimos(valorAdquisicion) > Math.round(UMBRAL_BIEN_INVERSION * 100) || vidaUtilAnios > 1;
}

/** Base amortizable en céntimos = valor de adquisición − valor residual (nunca negativa). */
function baseCent(b: BienInversion): number {
  return Math.max(0, aCentimos(b.valorAdquisicion) - aCentimos(b.valorResidual));
}

/** Tipo anual: coeficiente máximo si existe; si no, 1 / vida útil. */
export function tipoAnualAmortizacion(b: BienInversion): number {
  if (b.coefPct && b.coefPct > 0) return b.coefPct / 100;
  return b.vidaUtilAnios > 0 ? 1 / b.vidaUtilAnios : 0;
}

/** Cuota de un ejercicio completo (sin prorrata ni tope), en euros. */
export function cuotaAnualCompleta(b: BienInversion): number {
  return deCentimos(Math.round(baseCent(b) * tipoAnualAmortizacion(b) + 1e-9));
}

/**
 * Meses amortizados desde la adquisición hasta el mes `mes` del año `anio`, ambos incluidos.
 * El mes de adquisición cuenta completo (prorrata por meses) y, si hay baja, el mes de baja es el último.
 * El número de días del año (bisiesto o no) NO influye: se prorratea siempre en doceavos.
 */
function mesesHasta(b: BienInversion, anio: number, mes: number): number {
  const a = partesFecha(b.fechaAdquisicion);
  const inicio = a.y * 12 + a.m;
  let fin = anio * 12 + mes;
  if (b.fechaBaja) {
    const bj = partesFecha(b.fechaBaja);
    fin = Math.min(fin, bj.y * 12 + bj.m);
  }
  return Math.max(0, fin - inicio + 1);
}

/** Amortización acumulada (céntimos) a final del mes indicado, con tope en la base amortizable. */
function acumuladaCent(b: BienInversion, anio: number, mes: number): number {
  const base = baseCent(b);
  const meses = mesesHasta(b, anio, mes);
  if (meses <= 0 || base <= 0) return 0;
  const bruto = Math.round((base * tipoAnualAmortizacion(b) * meses) / 12 + 1e-9);
  return Math.min(base, bruto);
}

/** Amortización acumulada (euros) a 31 de diciembre del año indicado. */
export function amortizacionAcumulada(b: BienInversion, anio: number): number {
  return deCentimos(acumuladaCent(b, anio, 12));
}

/**
 * Cuota de amortización del ejercicio `anio` hasta el mes `hastaMes` (12 = año completo).
 *   acumulada(anio, mes) = min(base amortizable, base × tipo × meses/12)
 *   cuota = acumulada(anio, hastaMes) − acumulada(anio−1, 12)
 * Primer año: prorrata por meses desde el mes de adquisición. Año de baja: hasta el mes de baja.
 */
export function cuotaAmortizacion(b: BienInversion, anio: number, hastaMes = 12): number {
  const cuota = acumuladaCent(b, anio, hastaMes) - acumuladaCent(b, anio - 1, 12);
  return deCentimos(Math.max(0, cuota));
}

/** Amortización total de un conjunto de bienes en el ejercicio (hasta `hastaMes`). */
export function amortizacionEjercicio(bienes: BienInversion[], anio: number, hastaMes = 12): number {
  let c = 0;
  for (const b of bienes) c += aCentimos(cuotaAmortizacion(b, anio, hastaMes));
  return deCentimos(c);
}

/** Meses de amortización de un ejercicio concreto (0-12), útil para la tabla. */
function mesesDelEjercicio(b: BienInversion, anio: number): number {
  return Math.max(0, mesesHasta(b, anio, 12) - mesesHasta(b, anio - 1, 12));
}

/**
 * Cuadro de amortización anual y acumulado: una fila por ejercicio desde el de adquisición
 * hasta amortizar la base completa, el año de baja o `hastaAnio` (lo que ocurra primero).
 */
export function tablaAmortizacion(b: BienInversion, hastaAnio?: number): FilaAmortizacion[] {
  const filas: FilaAmortizacion[] = [];
  const inicio = partesFecha(b.fechaAdquisicion).y;
  const base = baseCent(b);
  const finBaja = b.fechaBaja ? partesFecha(b.fechaBaja).y : Infinity;
  const limite = Math.min(hastaAnio ?? Infinity, finBaja, inicio + 100);
  for (let anio = inicio; anio <= limite; anio++) {
    const acum = acumuladaCent(b, anio, 12);
    const prev = acumuladaCent(b, anio - 1, 12);
    const cuotaCent = acum - prev;
    let meses = mesesDelEjercicio(b, anio);
    // Último ejercicio: solo cuentan los meses necesarios para agotar la base amortizable.
    const mensual = (base * tipoAnualAmortizacion(b)) / 12;
    if (acum >= base && mensual > 0 && cuotaCent > 0) meses = Math.min(meses, Math.ceil(cuotaCent / mensual - 1e-9));
    filas.push({
      anio,
      meses,
      cuota: deCentimos(cuotaCent),
      acumulada: deCentimos(acum),
      valorNeto: deCentimos(aCentimos(b.valorAdquisicion) - acum),
    });
    if (acum >= base) break;
  }
  return filas;
}
