/**
 * Calendario fiscal español simplificado (plazos generales de presentación).
 * Es una ayuda orientadora: no contempla domiciliación bancaria, festivos ni prórrogas.
 *
 *  · 303 y 130 (trimestrales): 1–20 abril · julio · octubre y 1–30 enero (4T).
 *  · 111 y 115 (trimestrales): 1–20 abril · julio · octubre y 1–20 enero (4T).
 *  · 390 (resumen anual IVA): 1–30 enero. · 347: febrero. · 100 (Renta): abril–junio.
 */

export type Modelo = "303" | "130" | "111" | "115" | "390" | "347" | "100";

export type Plazo = {
  modelo: Modelo;
  nombre: string;
  /** Periodo al que se refiere ("2T 2026", "Ejercicio 2025"). */
  periodo: string;
  inicio: Date;
  fin: Date;
  /** Días naturales hasta el fin del plazo (0 = hoy, negativo = vencido). */
  diasRestantes: number;
  estado: "abierto" | "proximo" | "vencido";
};

const NOMBRES: Record<Modelo, string> = {
  "303": "IVA trimestral",
  "130": "Pago fraccionado IRPF",
  "111": "Retenciones profesionales",
  "115": "Retenciones de alquileres",
  "390": "Resumen anual de IVA",
  "347": "Operaciones con terceros",
  "100": "Declaración de la Renta",
};

type PlazoBase = Omit<Plazo, "diasRestantes" | "estado">;

function dia(y: number, m: number, d: number): Date {
  return new Date(y, m, d);
}
function inicioDelDia(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function diasEntre(a: Date, b: Date): number {
  return Math.round((inicioDelDia(b).getTime() - inicioDelDia(a).getTime()) / 86_400_000);
}

/** Todos los plazos cuyo periodo corresponde al ejercicio `anio` (se presentan en `anio` o `anio + 1`). */
function plazosDelEjercicio(anio: number, autonomo: boolean): PlazoBase[] {
  const lista: PlazoBase[] = [];
  const trimestrales: Modelo[] = autonomo ? ["303", "130", "111", "115"] : ["303", "111", "115"];
  const ventanas = [
    { trim: 1, ini: dia(anio, 3, 1), fin: dia(anio, 3, 20) },
    { trim: 2, ini: dia(anio, 6, 1), fin: dia(anio, 6, 20) },
    { trim: 3, ini: dia(anio, 9, 1), fin: dia(anio, 9, 20) },
    { trim: 4, ini: dia(anio + 1, 0, 1), fin: dia(anio + 1, 0, 20) },
  ];
  for (const modelo of trimestrales) {
    for (const v of ventanas) {
      // 4T de 303 y 130: hasta el 30 de enero.
      const fin = v.trim === 4 && (modelo === "303" || modelo === "130") ? dia(anio + 1, 0, 30) : v.fin;
      lista.push({ modelo, nombre: NOMBRES[modelo], periodo: `${v.trim}T ${anio}`, inicio: v.ini, fin });
    }
  }
  lista.push({ modelo: "390", nombre: NOMBRES["390"], periodo: `Ejercicio ${anio}`, inicio: dia(anio + 1, 0, 1), fin: dia(anio + 1, 0, 30) });
  // día 0 de marzo = último día de febrero (bisiestos incluidos)
  lista.push({ modelo: "347", nombre: NOMBRES["347"], periodo: `Ejercicio ${anio}`, inicio: dia(anio + 1, 1, 1), fin: dia(anio + 1, 2, 0) });
  if (autonomo) {
    lista.push({ modelo: "100", nombre: NOMBRES["100"], periodo: `Ejercicio ${anio}`, inicio: dia(anio + 1, 3, 1), fin: dia(anio + 1, 5, 30) });
  }
  return lista;
}

/**
 * Próximos plazos a partir de `hoy`, ordenados por fecha de fin.
 * Incluye los abiertos ahora y los que se abren dentro de `horizonteDias`.
 * Con `gracia` > 0 se muestran también los vencidos en los últimos `gracia` días.
 */
export function proximosPlazos(
  hoy: Date = new Date(),
  opciones: { autonomo?: boolean; max?: number; horizonteDias?: number; gracia?: number } = {},
): Plazo[] {
  const { autonomo = true, max = 6, horizonteDias = 120, gracia = 0 } = opciones;
  const base = inicioDelDia(hoy);
  const todos: Plazo[] = [];
  for (const anio of [hoy.getFullYear() - 1, hoy.getFullYear(), hoy.getFullYear() + 1]) {
    for (const p of plazosDelEjercicio(anio, autonomo)) {
      const diasRestantes = diasEntre(base, p.fin);
      const diasHastaInicio = diasEntre(base, p.inicio);
      const estado: Plazo["estado"] = diasRestantes < 0 ? "vencido" : diasHastaInicio <= 0 ? "abierto" : "proximo";
      todos.push({ ...p, diasRestantes, estado });
    }
  }
  return todos
    .filter((p) => {
      if (p.estado === "vencido") return -p.diasRestantes <= gracia;
      if (p.estado === "abierto") return true;
      return diasEntre(base, p.inicio) <= horizonteDias;
    })
    .sort((a, b) => a.fin.getTime() - b.fin.getTime() || a.modelo.localeCompare(b.modelo))
    .slice(0, max);
}

/** "20 abr 2026" */
export function fechaCorta(d: Date): string {
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}
