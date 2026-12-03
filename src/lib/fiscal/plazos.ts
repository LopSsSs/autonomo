import { fechaES } from "@/lib/utils";
import type { FechaISO, ModeloId, Plazo } from "./types";
import { aISO, diaEpoca, fechaDeDate, iso, partesFecha, ultimoDiaMes } from "./util";

/** Días de antelación para marcar un plazo como urgente. */
export const DIAS_AVISO = 15;

const DESCRIPCION: Record<ModeloId, string> = {
  "303": "IVA trimestral",
  "130": "Pago fraccionado del IRPF",
  "111": "Retenciones a profesionales y trabajadores",
  "115": "Retenciones por alquileres",
  "390": "Resumen anual del IVA",
  "347": "Operaciones con terceros",
  "100": "Declaración de la Renta",
};

type PlazoBase = Omit<Plazo, "diasRestantes" | "estado" | "urgente">;

/** Si el último día cae en sábado o domingo, el plazo se prorroga al lunes siguiente. (No contempla festivos.) */
export function ajustarInhabil(fecha: FechaISO): FechaISO {
  const dia = diaEpoca(fecha);
  const dow = new Date(dia * 86_400_000).getUTCDay(); // 0 = domingo, 6 = sábado
  if (dow === 6) return aISO(dia + 2);
  if (dow === 0) return aISO(dia + 1);
  return fecha;
}

/**
 * Plazos de presentación cuyo ÚLTIMO día cae en el año `anio`:
 *   · 303 y 130: 1–20 de abril (1T), julio (2T), octubre (3T) y 1–30 de enero (4T del año anterior)
 *   · 111 y 115: 1–20 de abril, julio, octubre y 1–20 de enero (4T)
 *   · 390: 1–30 de enero (ejercicio anterior)
 *   · 347: febrero completo (28 o 29 días según año bisiesto)
 *   · 100: 1 de abril – 30 de junio (la fecha de inicio real de la campaña varía cada año)
 */
export function calendarioAnio(anio: number): PlazoBase[] {
  const lista: PlazoBase[] = [];
  const add = (modelo: ModeloId, periodo: string, inicio: FechaISO, finBruto: FechaISO) =>
    lista.push({ modelo, descripcion: DESCRIPCION[modelo], periodo, inicio, fin: ajustarInhabil(finBruto) });

  // 4T del año anterior (enero)
  const p4 = `4T ${anio - 1}`;
  add("303", p4, iso(anio, 1, 1), iso(anio, 1, 30));
  add("130", p4, iso(anio, 1, 1), iso(anio, 1, 30));
  add("111", p4, iso(anio, 1, 1), iso(anio, 1, 20));
  add("115", p4, iso(anio, 1, 1), iso(anio, 1, 20));
  add("390", `Ejercicio ${anio - 1}`, iso(anio, 1, 1), iso(anio, 1, 30));
  add("347", `Ejercicio ${anio - 1}`, iso(anio, 2, 1), iso(anio, 2, ultimoDiaMes(anio, 2)));

  // 1T, 2T y 3T (abril, julio, octubre)
  const trimestres: [number, number][] = [
    [1, 4],
    [2, 7],
    [3, 10],
  ];
  for (const [t, mes] of trimestres) {
    for (const m of ["303", "130", "111", "115"] as ModeloId[]) {
      add(m, `${t}T ${anio}`, iso(anio, mes, 1), iso(anio, mes, 20));
    }
  }
  add("100", `Ejercicio ${anio - 1}`, iso(anio, 4, 1), iso(anio, 6, 30));
  return lista;
}

/** Días naturales entre `hoy` y el último día del plazo (negativo si ya venció). */
export function diasRestantes(fin: FechaISO, hoy: FechaISO | Date = new Date()): number {
  const h = typeof hoy === "string" ? hoy : fechaDeDate(hoy);
  return diaEpoca(fin) - diaEpoca(h);
}

export interface OpcionesPlazos {
  /** Horizonte en días para plazos que aún no han abierto (por defecto 120). */
  horizonteDias?: number;
  incluirVencidos?: boolean;
  /** Limitar a estos modelos. */
  modelos?: ModeloId[];
  /** Si está exento del 130 por la regla del 70 %, se omite ese modelo. */
  exento130?: boolean;
}

/** Plazos vigentes y próximos a partir de `fecha`, ordenados por fecha de vencimiento. */
export function proximosPlazos(fecha: FechaISO | Date = new Date(), opciones: OpcionesPlazos = {}): Plazo[] {
  const hoy = typeof fecha === "string" ? fecha.slice(0, 10) : fechaDeDate(fecha);
  const horizonte = opciones.horizonteDias ?? 120;
  const anio = partesFecha(hoy).y;
  const hoyDia = diaEpoca(hoy);

  const salida: Plazo[] = [];
  for (const base of [...calendarioAnio(anio), ...calendarioAnio(anio + 1)]) {
    if (opciones.modelos && !opciones.modelos.includes(base.modelo)) continue;
    if (opciones.exento130 && base.modelo === "130") continue;
    const dias = diaEpoca(base.fin) - hoyDia;
    const estado: Plazo["estado"] = hoyDia < diaEpoca(base.inicio) ? "proximo" : hoyDia <= diaEpoca(base.fin) ? "abierto" : "vencido";
    if (estado === "vencido" && !opciones.incluirVencidos) continue;
    if (estado === "proximo" && diaEpoca(base.inicio) - hoyDia > horizonte) continue;
    salida.push({ ...base, diasRestantes: dias, estado, urgente: estado !== "vencido" && dias <= DIAS_AVISO });
  }
  salida.sort((a, b) => diaEpoca(a.fin) - diaEpoca(b.fin) || a.modelo.localeCompare(b.modelo));
  return salida;
}

/** Mensajes de aviso para los plazos que vencen en ≤ `dias` días (por defecto 15). */
export function avisosPlazos(plazos: Plazo[], dias = DIAS_AVISO): string[] {
  return plazos
    .filter((p) => p.estado !== "vencido" && p.diasRestantes <= dias)
    .map((p) => {
      const cuando = p.diasRestantes === 0 ? "vence HOY" : p.diasRestantes === 1 ? "vence mañana" : `vence en ${p.diasRestantes} días`;
      return `Modelo ${p.modelo} (${p.periodo}): ${cuando} (${fechaES(p.fin)}).`;
    });
}
