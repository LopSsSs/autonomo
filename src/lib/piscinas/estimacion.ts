/** Interpreta la respuesta de la IA sobre una foto de piscina. El rango lo calcula la app, no el modelo. */
import { z } from "zod";
import { volumenM3 } from "./calculos";
import type { Estimacion } from "./tipos";

/** Margen mínimo del rango (±) según haya o no una medida de referencia. */
export const MARGEN_CON_REFERENCIA = 0.1;
export const MARGEN_SIN_REFERENCIA = 0.35;

const medida = (max: number) =>
  z.object({ estimado: z.coerce.number().positive().max(max), min: z.coerce.number().positive().max(max), max: z.coerce.number().positive().max(max) });

const esquema = z.object({
  es_piscina: z.boolean(),
  forma: z.enum(["rectangular", "ovalada", "rinon", "libre"]).catch("libre"),
  referencia_usada: z.boolean().catch(false),
  largo: medida(100).nullish(),
  ancho: medida(100).nullish(),
  profundidad: medida(10).nullish(),
  observaciones: z.string().max(2000).catch(""),
});

const r1 = (n: number) => Math.round(n * 10) / 10;

export function interpretarEstimacion(bruto: unknown, hayReferencia: boolean): { estimacion?: Estimacion; error?: string } {
  const r = esquema.safeParse(bruto);
  if (!r.success) return { error: "La IA no devolvió una estimación válida. Prueba otra vez." };
  const d = r.data;
  if (!d.es_piscina || !d.largo || !d.ancho || !d.profundidad) {
    return { error: "No se ve bien el vaso de la piscina. Haz la foto desde una esquina, con la piscina entera." };
  }
  const conReferencia = hayReferencia && d.referencia_usada;
  const margen = conReferencia ? MARGEN_CON_REFERENCIA : MARGEN_SIN_REFERENCIA;
  const centro = volumenM3(d.forma, d.largo.estimado, d.ancho.estimado, d.profundidad.estimado)!;
  const bajo = volumenM3(d.forma, Math.min(d.largo.min, d.largo.estimado), Math.min(d.ancho.min, d.ancho.estimado), Math.min(d.profundidad.min, d.profundidad.estimado))!;
  const alto = volumenM3(d.forma, Math.max(d.largo.max, d.largo.estimado), Math.max(d.ancho.max, d.ancho.estimado), Math.max(d.profundidad.max, d.profundidad.estimado))!;
  return {
    estimacion: {
      forma: d.forma, largo: d.largo.estimado, ancho: d.ancho.estimado, profundidad: d.profundidad.estimado,
      volumenMin: r1(Math.min(bajo, centro * (1 - margen))), volumenMax: r1(Math.max(alto, centro * (1 + margen))),
      conReferencia, observaciones: d.observaciones,
    },
  };
}

/** Rango al corregir las medidas a mano sobre la estimación. */
export function rangoCorregido(est: Estimacion, m: Pick<Estimacion, "forma" | "largo" | "ancho" | "profundidad">): Estimacion {
  const igual = est.forma === m.forma && est.largo === m.largo && est.ancho === m.ancho && est.profundidad === m.profundidad;
  if (igual) return est;
  const centro = volumenM3(m.forma, m.largo, m.ancho, m.profundidad) ?? 0;
  const margen = est.conReferencia ? MARGEN_CON_REFERENCIA : MARGEN_SIN_REFERENCIA;
  return { ...est, ...m, volumenMin: r1(centro * (1 - margen)), volumenMax: r1(centro * (1 + margen)) };
}
