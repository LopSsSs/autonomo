import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const EUR = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const NUM = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1234.5 -> "1.234,50 €" */
export function eur(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return EUR.format(Number.isFinite(v) ? v : 0);
}
/** 1234.5 -> "1.234,50" */
export function num2(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return NUM.format(Number.isFinite(v) ? v : 0);
}
/** Redondeo bancario-seguro a 2 decimales (evita 1.005 -> 1.00). */
export function r2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
/** "2026-12-02" -> "02-12-2026" */
export function fechaES(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const s = typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  const [y, m, day] = s.split("-");
  return `${day}-${m}-${y}`;
}
/** Fecha local de hoy en ISO (YYYY-MM-DD), sin desfase de zona horaria. */
export function hoyISO(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
/** Suma días a una fecha ISO (YYYY-MM-DD) sin desfases de zona horaria. */
export function sumarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}
export function nombreArchivoSeguro(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
}
