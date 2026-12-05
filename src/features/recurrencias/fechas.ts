/** Fechas de las recurrencias (puras, sin zona horaria: trabajan con «AAAA-MM-DD»). */
export type Frecuencia = "mensual" | "trimestral" | "anual";
export const MESES_FRECUENCIA: Record<Frecuencia, number> = { mensual: 1, trimestral: 3, anual: 12 };
export const ETIQUETA_FRECUENCIA: Record<Frecuencia, string> = { mensual: "cada mes", trimestral: "cada trimestre", anual: "cada año" };

/** Suma meses a una fecha ISO; si el día no existe en el mes de destino se queda en el último (31-01 + 1 mes → 28/29-02). */
export function sumarMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.split("-").map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

/** Primera repetición posterior a hoy a partir de la fecha de la plantilla (nunca genera fechas pasadas en bloque). */
export function primeraRepeticion(baseIso: string, f: Frecuencia, hoyIso: string): string {
  let n = 1;
  let fecha = sumarMeses(baseIso, MESES_FRECUENCIA[f]);
  while (fecha <= hoyIso && n < 1200) {
    n += 1;
    fecha = sumarMeses(baseIso, MESES_FRECUENCIA[f] * n);
  }
  return fecha;
}
