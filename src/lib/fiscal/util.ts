import { r2 } from "@/lib/utils";
import type { FechaISO, Trimestre } from "./types";

/** Convierte euros a céntimos enteros (tolera 1,005 * 100 = 100,4999…). */
export function aCentimos(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100 + Math.sign(n) * 1e-6);
}

export function deCentimos(c: number): number {
  return c / 100;
}

/** Suma exacta en céntimos: sumar(0.1, 0.2) === 0.3. */
export function sumar(...valores: number[]): number {
  let c = 0;
  for (const v of valores) c += aCentimos(v);
  return deCentimos(c);
}

export function sumaPor<T>(items: readonly T[], f: (t: T) => number): number {
  let c = 0;
  for (const it of items) c += aCentimos(f(it));
  return deCentimos(c);
}

/** importe × pct / 100 redondeado a 2 decimales. */
export function porcentaje(importe: number, pct: number): number {
  return r2((importe * pct) / 100);
}

export function num(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

/** Descompone `YYYY-MM-DD` sin pasar por zonas horarias. */
export function partesFecha(f: FechaISO): { y: number; m: number; d: number } {
  const [y, m, d] = f.slice(0, 10).split("-").map(Number);
  return { y: y ?? 0, m: m ?? 1, d: d ?? 1 };
}

export function anioDe(f: FechaISO): number {
  return partesFecha(f).y;
}

export function trimestreDe(f: FechaISO): Trimestre {
  return (Math.floor((partesFecha(f).m - 1) / 3) + 1) as Trimestre;
}

export function enTrimestre(f: FechaISO, anio: number, trimestre: Trimestre): boolean {
  return anioDe(f) === anio && trimestreDe(f) === trimestre;
}

/** ¿La fecha cae en el año y hasta el trimestre indicado (acumulado)? */
export function hastaTrimestre(f: FechaISO, anio: number, trimestre: Trimestre): boolean {
  return anioDe(f) === anio && trimestreDe(f) <= trimestre;
}

/** Día absoluto UTC (días desde 1970) para restar fechas sin efectos de horario de verano. */
export function diaEpoca(f: FechaISO): number {
  const { y, m, d } = partesFecha(f);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function aISO(dia: number): FechaISO {
  const dt = new Date(dia * 86_400_000);
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${m}-${d}`;
}

export function fechaDeDate(d: Date): FechaISO {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dd}`;
}

export function esBisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

export function ultimoDiaMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

export function iso(y: number, m: number, d: number): FechaISO {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** NIF normalizado para agrupar (mayúsculas, sin espacios ni guiones). */
export function normalizaNif(nif: string | null | undefined): string {
  return (nif ?? "").toUpperCase().replace(/[\s.-]/g, "");
}
