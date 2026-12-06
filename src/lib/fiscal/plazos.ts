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
  "190": "Resumen anual de retenciones (trabajo y profesionales)",
  "180": "Resumen anual de retenciones por alquileres",
  "349": "Operaciones intracomunitarias",
};

type PlazoBase = Omit<Plazo, "diasRestantes" | "estado" | "urgente">;

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher) como día de época. */
function pascua(anio: number): number {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return diaEpoca(iso(anio, mes, dia));
}

/**
 * Festivos NACIONALES del año (1 y 6 de enero, Viernes Santo, 1 de mayo, 15 de agosto, 12 de octubre, 1 de noviembre,
 * 6 y 8 de diciembre y 25 de diciembre). NO incluye los autonómicos ni los locales: si el último día de plazo coincide con
 * uno de ellos, el plazo también se prorroga, así que conviene comprobarlo.
 */
export function festivosNacionales(anio: number): Set<FechaISO> {
  return new Set<FechaISO>([
    iso(anio, 1, 1),
    iso(anio, 1, 6),
    aISO(pascua(anio) - 2),
    iso(anio, 5, 1),
    iso(anio, 8, 15),
    iso(anio, 10, 12),
    iso(anio, 11, 1),
    iso(anio, 12, 6),
    iso(anio, 12, 8),
    iso(anio, 12, 25),
  ]);
}

/** Si el último día cae en sábado, domingo o festivo nacional, el plazo se prorroga al primer día hábil siguiente. */
export function ajustarInhabil(fecha: FechaISO): FechaISO {
  let dia = diaEpoca(fecha);
  for (let i = 0; i < 10; i++) {
    const f = aISO(dia);
    const dow = new Date(dia * 86_400_000).getUTCDay(); // 0 = domingo, 6 = sábado
    if (dow !== 0 && dow !== 6 && !festivosNacionales(partesFecha(f).y).has(f)) return f;
    dia += 1;
  }
  return aISO(dia);
}

/**
 * Plazos de presentación cuyo ÚLTIMO día cae en el año `anio`:
 *   · 303 y 130: 1–20 de abril (1T), julio (2T), octubre (3T) y 1–30 de enero (4T del año anterior)
 *   · 111 y 115: 1–20 de abril, julio, octubre y 1–20 de enero (4T)
 *   · 390: 1–30 de enero (ejercicio anterior)
 *   · 347: febrero completo (28 o 29 días según año bisiesto)
 *   · 190 y 180: 1–31 de enero (resumen del ejercicio anterior)
 *   · 349: como el 303 en trimestral (1–20 de abril, julio y octubre; 4T 1–30 de enero). Si las entregas superan 50.000 €/trimestre es mensual
 *   · 100: 1 de abril – 30 de junio (la fecha de inicio real de la campaña varía cada año)
 *
 * Domiciliación bancaria (`finDomiciliacion`, solo modelos con ingreso: 303, 130, 111, 115 y 100), según
 * el art. 3.2 y el Anexo II de la Orden EHA/1658/2009 (mod. Orden HAC/241/2025):
 *   · Trimestrales con fin el día 20 (303, 130, 111, 115 en 1T–3T; 111 y 115 en 4T): día 15
 *   · 303 y 130 del 4T (fin 30 de enero): 25 de enero
 *   · 100 Renta (fin 30 de junio): 25 de junio
 *   · Si el último día del plazo general de presentación (`finBruto`) es inhábil, el plazo de domiciliación se
 *     amplía en el mismo número de días que el plazo general (art. 3.2 Orden EHA/1658/2009), manteniendo el
 *     margen de 5 días naturales respecto a `fin`. No contempla festivos locales de Madrid ni ampliaciones
 *     excepcionales del Calendario del Contribuyente de un ejercicio concreto.
 */
export function calendarioAnio(anio: number): PlazoBase[] {
  const lista: PlazoBase[] = [];
  const add = (modelo: ModeloId, periodo: string, inicio: FechaISO, finBruto: FechaISO, domBruto?: FechaISO) => {
    const fin = ajustarInhabil(finBruto);
    const desplazamiento = diaEpoca(fin) - diaEpoca(finBruto);
    const plazo: PlazoBase = { modelo, descripcion: DESCRIPCION[modelo], periodo, inicio, fin };
    if (domBruto) plazo.finDomiciliacion = aISO(diaEpoca(domBruto) + desplazamiento);
    lista.push(plazo);
  };

  // 4T del año anterior (enero)
  const p4 = `4T ${anio - 1}`;
  add("303", p4, iso(anio, 1, 1), iso(anio, 1, 30), iso(anio, 1, 25));
  add("130", p4, iso(anio, 1, 1), iso(anio, 1, 30), iso(anio, 1, 25));
  add("111", p4, iso(anio, 1, 1), iso(anio, 1, 20), iso(anio, 1, 15));
  add("115", p4, iso(anio, 1, 1), iso(anio, 1, 20), iso(anio, 1, 15));
  add("390", `Ejercicio ${anio - 1}`, iso(anio, 1, 1), iso(anio, 1, 30));
  add("347", `Ejercicio ${anio - 1}`, iso(anio, 2, 1), iso(anio, 2, ultimoDiaMes(anio, 2)));
  add("190", `Ejercicio ${anio - 1}`, iso(anio, 1, 1), iso(anio, 1, 31));
  add("180", `Ejercicio ${anio - 1}`, iso(anio, 1, 1), iso(anio, 1, 31));
  add("349", p4, iso(anio, 1, 1), iso(anio, 1, 30));

  // 1T, 2T y 3T (abril, julio, octubre)
  const trimestres: [number, number][] = [
    [1, 4],
    [2, 7],
    [3, 10],
  ];
  for (const [t, mes] of trimestres) {
    for (const m of ["303", "130", "111", "115", "349"] as ModeloId[]) {
      const dom = m === "349" ? undefined : iso(anio, mes, 15);
      add(m, `${t}T ${anio}`, iso(anio, mes, 1), iso(anio, mes, 20), dom);
    }
  }
  add("100", `Ejercicio ${anio - 1}`, iso(anio, 4, 1), iso(anio, 6, 30), iso(anio, 6, 25));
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
