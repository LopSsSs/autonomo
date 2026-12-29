/** Cálculos de piscina (funciones puras, con tests). Unidades métricas. */
import type { Forma } from "./tipos";

/** Fracción del rectángulo largo × ancho que ocupa cada forma. Riñón y libre son aproximaciones. */
export const FACTOR_FORMA: Record<Forma, number> = { rectangular: 1, ovalada: Math.PI / 4, rinon: 0.75, libre: 0.8 };
export const SAL_OBJETIVO_GL = 4;
export const RENOVACIONES_DIA = 1.5;

const red = (n: number, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
const positivo = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export function volumenM3(forma: Forma, largo: number | null, ancho: number | null, profundidad: number | null): number | null {
  if (!positivo(largo) || !positivo(ancho) || !positivo(profundidad)) return null;
  return red(largo * ancho * profundidad * FACTOR_FORMA[forma]);
}

/** 1 g/L = 1 kg/m³. Si ya hay sal en el agua, solo se calcula la diferencia. */
export function salKg(volumen: number | null, objetivoGl = SAL_OBJETIVO_GL, actualGl = 0): number | null {
  if (!positivo(volumen) || !positivo(objetivoGl) || !(actualGl >= 0)) return null;
  return red(Math.max(0, objetivoGl - actualGl) * volumen, 1);
}

/** Horas de filtración al día para renovar el agua las veces indicadas (máximo 24). */
export function horasFiltracion(volumen: number | null, caudalM3h: number | null, renovaciones = RENOVACIONES_DIA) {
  if (!positivo(volumen) || !positivo(caudalM3h) || !positivo(renovaciones)) return null;
  const unaRenovacion = volumen / caudalM3h;
  const necesarias = unaRenovacion * renovaciones;
  return { unaRenovacion: red(unaRenovacion, 1), recomendadas: red(Math.min(24, necesarias), 1), insuficiente: necesarias > 24 };
}

const N1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
export const num1 = (n: number) => N1.format(n);

/** 6.25 -> «6 h 15 min» */
export function textoHoras(h: number): string {
  const min = Math.round(h * 60);
  const horas = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${horas} h ${resto} min` : `${horas} h`;
}

/** El volumen estimado por foto se muestra siempre como rango, nunca como cifra exacta. */
export function textoVolumen(o: {
  volumen_m3: number | null; volumen_origen: string; estimacion: { volumenMin: number; volumenMax: number } | null;
}): string {
  if (o.volumen_origen === "foto" && o.estimacion) {
    return `${num1(o.estimacion.volumenMin)}–${num1(o.estimacion.volumenMax)} m³ (estimado por foto)`;
  }
  return o.volumen_m3 === null ? "Sin medidas" : `${num1(o.volumen_m3)} m³`;
}
