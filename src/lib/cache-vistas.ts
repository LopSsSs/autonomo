/**
 * Caché «stale-while-revalidate» en memoria para las vistas privadas.
 *
 * - Clave = ámbito (usuario + empresa) + vista + filtros serializados de forma estable.
 * - Volver a una vista ya visitada pinta al instante con el último dato y lo revalida en segundo plano.
 * - Peticiones idénticas en vuelo se comparten (no se relanza la misma consulta dos veces).
 * - Cambiar de usuario o de empresa, o cerrar sesión, vacía TODO (nunca se mezclan datos de dos empresas).
 * - Tras una mutación, `invalidarVistas` marca como caducadas las vistas afectadas y las revalida si están montadas.
 * Solo vive en memoria de la pestaña: nada se guarda en disco.
 */

export type EstadoEntrada<T> = { datos?: T; error?: string; actualizado: number; cargando: boolean };

type Entrada = { estado: EstadoEntrada<unknown>; promesa?: Promise<unknown>; caducada: boolean; oyentes: Set<() => void>; vista: string };

const MAX_ENTRADAS = 60;
const VACIO: EstadoEntrada<never> = Object.freeze({ actualizado: 0, cargando: false });

let ambitoActual: string | null = null;
const entradas = new Map<string, Entrada>();

/** Serialización estable (orden de claves fijo) para que {a,b} y {b,a} den la misma clave. */
export function serializarFiltros(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(serializarFiltros).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${serializarFiltros(o[k])}`)
    .join(",")}}`;
}

export function claveVista(ambito: { userId: string; empresaId: string }, vista: string, filtros?: unknown): string {
  return `${ambito.userId}|${ambito.empresaId}|${vista}|${serializarFiltros(filtros ?? null)}`;
}

/** Fija el ámbito (usuario + empresa). Si cambia, se vacía la caché entera. */
export function fijarAmbito(userId: string, empresaId: string): void {
  const nuevo = `${userId}|${empresaId}`;
  if (ambitoActual !== nuevo) {
    purgarCache();
    ambitoActual = nuevo;
  }
}

/** Vacía toda la caché (cierre de sesión o cambio de empresa) y avisa a los componentes montados. */
export function purgarCache(): void {
  const avisar: (() => void)[] = [];
  for (const [k, e] of entradas) {
    if (e.oyentes.size === 0) {
      entradas.delete(k);
      continue;
    }
    // Las vistas montadas siguen suscritas a su entrada: se vacía (sin datos de la empresa anterior) en vez de borrarla.
    e.estado = { actualizado: 0, cargando: false };
    e.caducada = true;
    e.promesa = undefined; // la carga en vuelo del ámbito anterior se descarta al terminar (comprobación de ámbito)
    avisar.push(...e.oyentes);
  }
  ambitoActual = null;
  // Fuera del render en curso: avisar de forma síncrona actualizaría otros componentes mientras se pinta uno.
  if (avisar.length) queueMicrotask(() => avisar.forEach((f) => f()));
}

function entrada(clave: string): Entrada {
  let e = entradas.get(clave);
  if (!e) {
    const vista = clave.split("|")[2] ?? "";
    e = { estado: VACIO, caducada: true, oyentes: new Set(), vista };
    entradas.set(clave, e);
    recortar();
  } else {
    // LRU: reinsertar la mueve al final.
    entradas.delete(clave);
    entradas.set(clave, e);
  }
  return e;
}

function recortar() {
  if (entradas.size <= MAX_ENTRADAS) return;
  for (const [k, e] of entradas) {
    if (entradas.size <= MAX_ENTRADAS) break;
    if (e.oyentes.size === 0 && !e.promesa) entradas.delete(k);
  }
}

function emitir(e: Entrada, estado: EstadoEntrada<unknown>) {
  e.estado = estado;
  e.oyentes.forEach((f) => f());
}

export function leerEstado<T>(clave: string): EstadoEntrada<T> {
  return (entradas.get(clave)?.estado as EstadoEntrada<T> | undefined) ?? (VACIO as EstadoEntrada<T>);
}

export function suscribir(clave: string, oyente: () => void): () => void {
  const e = entrada(clave);
  e.oyentes.add(oyente);
  return () => {
    e.oyentes.delete(oyente);
  };
}

/** Lanza (o reutiliza) la carga de una clave. Si durante la carga cambia el ámbito, el resultado se descarta. */
export function revalidar<T>(clave: string, cargar: () => Promise<T>, forzar = false): Promise<T | undefined> {
  const e = entrada(clave);
  if (e.promesa) return e.promesa as Promise<T | undefined>;
  if (!forzar && !e.caducada) return Promise.resolve(e.estado.datos as T | undefined);
  const ambito = ambitoActual;
  emitir(e, { ...e.estado, cargando: true });
  let p: Promise<T | undefined> | undefined = undefined; // se compara dentro del finally
  p = (async () => {
    try {
      const datos = await cargar();
      if (ambito !== ambitoActual || entradas.get(clave) !== e) return undefined;
      e.caducada = false;
      emitir(e, { datos, actualizado: Date.now(), cargando: false });
      return datos;
    } catch (err) {
      if (ambito === ambitoActual && entradas.get(clave) === e) {
        // actualizado = hora del intento fallido: evita reintentos en bucle (la vista no lo verá «viejo» hasta 30 s después).
        e.caducada = false;
        emitir(e, { ...e.estado, error: err instanceof Error ? err.message : String(err), actualizado: Date.now(), cargando: false });
      }
      return undefined;
    } finally {
      if (e.promesa === p) e.promesa = undefined;
    }
  })();
  e.promesa = p;
  return p;
}

/**
 * Marca como caducadas las vistas indicadas (o todas) tras una mutación.
 * Las vistas montadas se enteran y revalidan solas; el dato viejo sigue visible mientras tanto.
 */
export function invalidarVistas(...vistas: string[]): void {
  for (const e of entradas.values()) {
    if (vistas.length === 0 || vistas.includes(e.vista)) {
      e.caducada = true;
      emitir(e, { ...e.estado }); // objeto nuevo: React repinta y el efecto de la vista revalida
    }
  }
}

export function estaCaducada(clave: string): boolean {
  return entradas.get(clave)?.caducada ?? true;
}

/** Solo para tests. */
export function _tamanoCache(): number {
  return entradas.size;
}
