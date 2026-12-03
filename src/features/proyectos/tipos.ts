/** Tipos y utilidades puras del módulo de proyectos, tareas y control horario. */

export type EstadoProyecto = "activo" | "pausado" | "cerrado";
export type EstadoTarea = "pendiente" | "en_curso" | "hecha";

export const ESTADO_PROYECTO_LABEL: Record<EstadoProyecto, string> = { activo: "Activo", pausado: "Pausado", cerrado: "Cerrado" };
export const ESTADO_TAREA_LABEL: Record<EstadoTarea, string> = { pendiente: "Pendiente", en_curso: "En curso", hecha: "Hecha" };
export const COLUMNAS_TABLERO: EstadoTarea[] = ["pendiente", "en_curso", "hecha"];
/** 1 = alta, 2 = media, 3 = baja. */
export const PRIORIDAD_LABEL: Record<number, string> = { 1: "Alta", 2: "Media", 3: "Baja" };

export type Proyecto = {
  id: string;
  empresa_id: string;
  tercero_id: string | null;
  nombre: string;
  descripcion: string | null;
  estado: EstadoProyecto;
  horas_presupuestadas: number | null;
  tarifa_hora: number | null;
  created_at: string;
};

export type Tarea = {
  id: string;
  empresa_id: string;
  proyecto_id: string | null;
  tercero_id: string | null;
  titulo: string;
  descripcion: string | null;
  estado: EstadoTarea;
  prioridad: number;
  vencimiento: string | null;
  orden: number;
};

export type RegistroTiempo = {
  id: string;
  empresa_id: string;
  user_id: string;
  proyecto_id: string | null;
  tercero_id: string | null;
  tarea_id: string | null;
  descripcion: string | null;
  inicio: string;
  fin: string | null;
  minutos: number | null;
  facturable: boolean;
  tarifa_hora: number | null;
  facturado_en_documento_id: string | null;
};

export type TerceroMin = { id: string; nombre: string; condiciones_pago_dias: number; forma_pago: string | null };

/** 95 -> "1 h 35 min"; 45 -> "45 min"; 120 -> "2 h". */
export function duracion(minutos: number | null | undefined): string {
  const m = Math.max(0, Math.round(Number(minutos ?? 0)));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${String(r).padStart(2, "0")} min`;
}

/** Milisegundos -> "01:05:09" (cronómetro). */
export function reloj(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  return [h, m, x].map((n) => String(n).padStart(2, "0")).join(":");
}

/** Horas como número con coma: 90 -> "1,5". */
export function horasDecimal(minutos: number): string {
  return (Math.round((minutos / 60) * 100) / 100).toString().replace(".", ",");
}

/**
 * Tiempo escrito por el usuario -> minutos enteros. Acepta "1,5", "1.5", "1:30", "1h30", "1h", "90m", "45 min".
 * Devuelve null si no se entiende o no es positivo.
 */
export function parseHoras(texto: string): number | null {
  const t = texto.trim().toLowerCase().replace(/\s+/g, "");
  if (t === "") return null;
  let min: number;
  let m = /^(\d+):(\d{1,2})$/.exec(t);
  if (m) {
    if (Number(m[2]) > 59) return null;
    min = Number(m[1]) * 60 + Number(m[2]);
  } else if ((m = /^(?:(\d+(?:[.,]\d+)?)h(?:oras?)?)?(?:(\d+)(?:m|min|mins|minutos?)?)?$/.exec(t)) && (m[1] !== undefined || m[2] !== undefined) && /[hm]/.test(t)) {
    min = Math.round(Number((m[1] ?? "0").replace(",", ".")) * 60) + Number(m[2] ?? 0);
  } else if ((m = /^(\d+(?:[.,]\d+)?)$/.exec(t))) {
    min = Math.round(Number(m[1].replace(",", ".")) * 60);
  } else {
    return null;
  }
  return Number.isFinite(min) && min > 0 && min <= 24 * 60 ? min : null;
}

/** Minutos de un registro: guardados o, si sigue abierto, desde el inicio hasta `ahora`. */
export function minutosRegistro(r: Pick<RegistroTiempo, "inicio" | "fin" | "minutos">, ahora: number): number {
  if (r.minutos !== null && r.minutos !== undefined) return r.minutos;
  const fin = r.fin ? Date.parse(r.fin) : ahora;
  return Math.max(0, Math.round((fin - Date.parse(r.inicio)) / 60000));
}

/**
 * Posición («orden») para insertar una tarea en una columna en el hueco `indice` (0 = al principio).
 * `ordenes` son los órdenes actuales de la columna, ya ordenados y sin la tarea movida.
 */
export function ordenEnHueco(ordenes: number[], indice: number): number {
  if (ordenes.length === 0) return 1;
  if (indice <= 0) return ordenes[0] - 1;
  if (indice >= ordenes.length) return ordenes[ordenes.length - 1] + 1;
  return (ordenes[indice - 1] + ordenes[indice]) / 2;
}
