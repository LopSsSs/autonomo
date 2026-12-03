/** Utilidades compartidas por los módulos de gestión (panel, clientes, cobros, proyectos, ajustes). */

/** Extrae un mensaje legible de cualquier error (Supabase devuelve objetos con `message`). */
export function errMsg(e: unknown): string {
  if (!e) return "Error desconocido";
  if (typeof e === "string") return e;
  if (typeof e === "object" && "message" in e && typeof (e as { message: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return "Error desconocido";
}

type Pagina<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/**
 * PostgREST corta en 1.000 filas por petición: recorre las páginas hasta agotar los resultados.
 * `consulta(desde, hasta)` debe devolver la consulta con `.range(desde, hasta)` aplicado.
 */
export async function traerTodo<T>(consulta: (desde: number, hasta: number) => Pagina<T>, tamano = 1000): Promise<T[]> {
  const todo: T[] = [];
  for (let desde = 0; ; desde += tamano) {
    const { data, error } = await consulta(desde, desde + tamano - 1);
    if (error) throw new Error(error.message);
    const filas = data ?? [];
    todo.push(...filas);
    if (filas.length < tamano) break;
    if (desde > 50_000) break; // salvaguarda
  }
  return todo;
}

/** Convierte "" en null (para columnas opcionales) y recorta espacios. */
export function nulo(s: string | null | undefined): string | null {
  const t = (s ?? "").trim();
  return t === "" ? null : t;
}

/** Número desde un campo de formulario con coma o punto decimal. Devuelve null si está vacío o no es válido. */
export function numForm(s: string | number | null | undefined): number | null {
  if (s === null || s === undefined) return null;
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Fecha ISO local (YYYY-MM-DD) de un Date. */
export function isoLocal(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dia}`;
}
