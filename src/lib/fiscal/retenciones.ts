import type {
  Arrendador180,
  BloqueRetencion,
  Clave190,
  GastoRecibido,
  Modelo111,
  Modelo115,
  Modelo180,
  Modelo190,
  Perceptor190,
  Periodo,
} from "./types";
import { aCentimos, anioDe, deCentimos, enTrimestre, normalizaNif } from "./util";

function filtrar(gastos: GastoRecibido[], periodo?: Periodo): GastoRecibido[] {
  return periodo ? gastos.filter((g) => enTrimestre(g.fecha, periodo.anio, periodo.trimestre)) : gastos;
}

/** Perceptor único: por NIF; sin NIF se cuenta cada gasto como perceptor distinto. */
function claveTercero(g: GastoRecibido): string {
  const nif = normalizaNif(g.proveedor_nif);
  return nif || `sin-nif:${g.id}`;
}

function bloque(gastos: GastoRecibido[]): BloqueRetencion {
  let percepciones = 0;
  let retenciones = 0;
  const perceptores = new Set<string>();
  for (const g of gastos) {
    percepciones += aCentimos(g.base_imponible);
    retenciones += aCentimos(g.retencion_irpf);
    perceptores.add(claveTercero(g));
  }
  return { perceptores: perceptores.size, percepciones: deCentimos(percepciones), retenciones: deCentimos(retenciones) };
}

/**
 * MODELO 111 — retenciones e ingresos a cuenta practicados a terceros (trimestral):
 *   · rendimientos del trabajo (tipo_retencion = 'trabajo')
 *   · actividades profesionales (tipo_retencion = 'profesional')
 *   percepciones = Σ base imponible (sin IVA) ; retenciones = Σ retención de IRPF practicada
 *   a ingresar = retenciones trabajo + retenciones profesionales
 */
export function modelo111(gastos: GastoRecibido[], periodo?: Periodo): Modelo111 {
  const gs = filtrar(gastos, periodo);
  const trabajo = bloque(gs.filter((g) => g.tipo_retencion === "trabajo"));
  const profesionales = bloque(gs.filter((g) => g.tipo_retencion === "profesional"));
  const total = aCentimos(trabajo.retenciones) + aCentimos(profesionales.retenciones);
  return { periodo: periodo ?? null, trabajo, profesionales, totalRetenciones: deCentimos(total), aIngresar: deCentimos(total) };
}

/**
 * MODELO 115 — retenciones por arrendamiento de inmuebles urbanos (trimestral, tipo general 19 %):
 *   base = Σ base imponible de los alquileres (tipo_retencion = 'alquiler') ; retenciones = Σ retención practicada
 */
export function modelo115(gastos: GastoRecibido[], periodo?: Periodo): Modelo115 {
  const gs = filtrar(gastos, periodo).filter((g) => g.tipo_retencion === "alquiler");
  const b = bloque(gs);
  return {
    periodo: periodo ?? null,
    arrendadores: b.perceptores,
    baseRetenciones: b.percepciones,
    retenciones: b.retenciones,
    aIngresar: b.retenciones,
  };
}

/** Suma por tercero (NIF) en céntimos. Sin NIF cada gasto cuenta como tercero distinto y se lista aparte. */
function agruparPorNif<T extends { nif: string; nombre: string }>(
  gastos: GastoRecibido[],
  crear: (g: GastoRecibido, nif: string) => T,
  sumar: (acc: T, g: GastoRecibido) => void,
  clave: (g: GastoRecibido, nif: string) => string = (_g, nif) => nif,
): { conNif: T[]; sinNif: T[] } {
  const conNif = new Map<string, T>();
  const sinNif: T[] = [];
  for (const g of gastos) {
    const nif = normalizaNif(g.proveedor_nif);
    if (!nif) {
      const solo = crear(g, "");
      sumar(solo, g);
      sinNif.push(solo);
      continue;
    }
    const k = clave(g, nif);
    let acc = conNif.get(k);
    if (!acc) {
      acc = crear(g, nif);
      conNif.set(k, acc);
    }
    sumar(acc, g);
  }
  return { conNif: [...conNif.values()], sinNif };
}

/**
 * MODELO 190 — resumen ANUAL de las retenciones de los 111 (enero del año siguiente). Una línea por perceptor y clave:
 *   · A = rendimientos del trabajo · G = actividades profesionales
 *   percepciones = Σ base imponible (sin IVA) · retenciones = Σ retención de IRPF practicada
 * Los perceptores sin NIF no se pueden declarar: se listan aparte para que se completen antes de presentar.
 */
export function modelo190(gastos: GastoRecibido[], anio: number): Modelo190 {
  const delAnio = gastos.filter(
    (g) => anioDe(g.fecha) === anio && (g.tipo_retencion === "trabajo" || g.tipo_retencion === "profesional"),
  );
  const claveDe = (g: GastoRecibido): Clave190 => (g.tipo_retencion === "trabajo" ? "A" : "G");
  const importes = new Map<Perceptor190, { p: number; r: number }>();
  const nuevo = (g: GastoRecibido, nif: string): Perceptor190 => {
    const p: Perceptor190 = { clave: claveDe(g), nif, nombre: (g.proveedor_nombre ?? "").trim() || "(sin nombre)", percepciones: 0, retenciones: 0 };
    importes.set(p, { p: 0, r: 0 });
    return p;
  };
  const sumar = (p: Perceptor190, g: GastoRecibido) => {
    const i = importes.get(p)!;
    i.p += aCentimos(g.base_imponible);
    i.r += aCentimos(g.retencion_irpf);
  };
  const { conNif, sinNif } = agruparPorNif(delAnio, nuevo, sumar, (g, nif) => `${claveDe(g)}|${nif}`);
  const cierra = (lista: Perceptor190[]) => {
    for (const p of lista) {
      const i = importes.get(p)!;
      p.percepciones = deCentimos(i.p);
      p.retenciones = deCentimos(i.r);
    }
    return lista;
  };
  const perceptores = cierra(conNif).sort((a, b) => a.clave.localeCompare(b.clave) || a.nif.localeCompare(b.nif));
  const sin = cierra(sinNif);
  const avisos: string[] = [];
  if (sin.length > 0) avisos.push(`${sin.length} perceptor(es) sin NIF: no se pueden incluir en el 190 hasta completarlos.`);
  return {
    anio,
    perceptores,
    totalPercepciones: deCentimos(perceptores.reduce((s, p) => s + aCentimos(p.percepciones), 0)),
    totalRetenciones: deCentimos(perceptores.reduce((s, p) => s + aCentimos(p.retenciones), 0)),
    sinNif: sin,
    avisos,
  };
}

/**
 * MODELO 180 — resumen ANUAL de las retenciones por alquiler de los 115 (enero del año siguiente).
 * Una línea por arrendador: base = Σ base imponible del alquiler · retenciones = Σ retención practicada.
 */
export function modelo180(gastos: GastoRecibido[], anio: number): Modelo180 {
  const delAnio = gastos.filter((g) => anioDe(g.fecha) === anio && g.tipo_retencion === "alquiler");
  const importes = new Map<Arrendador180, { b: number; r: number }>();
  const nuevo = (g: GastoRecibido, nif: string): Arrendador180 => {
    const a: Arrendador180 = { nif, nombre: (g.proveedor_nombre ?? "").trim() || "(sin nombre)", base: 0, retenciones: 0 };
    importes.set(a, { b: 0, r: 0 });
    return a;
  };
  const sumar = (a: Arrendador180, g: GastoRecibido) => {
    const i = importes.get(a)!;
    i.b += aCentimos(g.base_imponible);
    i.r += aCentimos(g.retencion_irpf);
  };
  const { conNif, sinNif } = agruparPorNif(delAnio, nuevo, sumar);
  const cierra = (lista: Arrendador180[]) => {
    for (const a of lista) {
      const i = importes.get(a)!;
      a.base = deCentimos(i.b);
      a.retenciones = deCentimos(i.r);
    }
    return lista;
  };
  const arrendadores = cierra(conNif).sort((a, b) => a.nif.localeCompare(b.nif));
  const sin = cierra(sinNif);
  const avisos: string[] = [];
  if (sin.length > 0) avisos.push(`${sin.length} arrendador(es) sin NIF: no se pueden incluir en el 180 hasta completarlos.`);
  return {
    anio,
    arrendadores,
    totalBase: deCentimos(arrendadores.reduce((s, a) => s + aCentimos(a.base), 0)),
    totalRetenciones: deCentimos(arrendadores.reduce((s, a) => s + aCentimos(a.retenciones), 0)),
    sinNif: sin,
    avisos,
  };
}
