/**
 * Cola offline de gastos (IndexedDB vía idb). Guarda el PDF (Blob), el borrador revisado y el resultado OCR.
 * Al volver la conexión se sincroniza de forma idempotente: cada elemento lleva un uuid de cliente que se usa
 * como `gastos.id` y como nombre del PDF en Storage, así un reintento nunca duplica el gasto.
 * Solo cliente: ninguna función toca IndexedDB hasta que se la llama.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { BorradorGasto, OcrGuardado } from "@/lib/scanner/tipos";

export type CodigoErrorGasto = "duplicado" | "validacion" | "red" | "otro";

/** Error de negocio al guardar un gasto: `codigo` decide si se reintenta (red) o se deja a revisión. */
export class ErrorGasto extends Error {
  readonly codigo: CodigoErrorGasto;
  constructor(codigo: CodigoErrorGasto, mensaje: string) {
    super(mensaje);
    this.name = "ErrorGasto";
    this.codigo = codigo;
  }
}

export function mensajeError(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e && typeof (e as { message: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return "Error desconocido";
}

/** ¿Es un fallo de conexión (reintentable) y no un rechazo del servidor? */
export function esErrorRed(e: unknown): boolean {
  if (e instanceof ErrorGasto) return e.codigo === "red";
  if (e instanceof TypeError) return true;
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  return /failed to fetch|network|load failed|fetch failed|networkerror/i.test(mensajeError(e));
}

export interface ItemCola {
  /** uuid de cliente: id del gasto y nombre del PDF. */
  id: string;
  empresaId: string;
  creado: string;
  pdf: Blob | null;
  paginas: number | null;
  borrador: BorradorGasto;
  ocr: OcrGuardado | null;
  intentos: number;
  ultimoError: string | null;
  /** "error" = el servidor lo rechazó; espera revisión manual (no se reintenta solo). */
  estado: "pendiente" | "error";
}

export type NuevoItemCola = Pick<ItemCola, "id" | "empresaId" | "pdf" | "paginas" | "borrador" | "ocr">;

interface EsquemaCola extends DBSchema {
  pendientes: { key: string; value: ItemCola; indexes: { "por-empresa": string } };
}

const NOMBRE_DB = "lops-erp-offline";
export const EVENTO_COLA = "lops:cola-gastos";
const NOMBRE_LOCK = "lops-sync-gastos";

let promesaDb: Promise<IDBPDatabase<EsquemaCola>> | null = null;
function abrir(): Promise<IDBPDatabase<EsquemaCola>> {
  promesaDb ??= openDB<EsquemaCola>(NOMBRE_DB, 1, {
    upgrade(db) {
      const s = db.createObjectStore("pendientes", { keyPath: "id" });
      s.createIndex("por-empresa", "empresaId");
    },
  });
  return promesaDb;
}

function avisarCambio() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_COLA));
}

export const colaDisponible = () => typeof indexedDB !== "undefined";

export async function encolar(nuevo: NuevoItemCola): Promise<void> {
  const db = await abrir();
  await db.put("pendientes", { ...nuevo, creado: new Date().toISOString(), intentos: 0, ultimoError: null, estado: "pendiente" });
  avisarCambio();
}

export async function listarCola(empresaId: string): Promise<ItemCola[]> {
  const db = await abrir();
  const todos = await db.getAllFromIndex("pendientes", "por-empresa", empresaId);
  return todos.sort((a, b) => a.creado.localeCompare(b.creado));
}

export async function contarCola(empresaId: string): Promise<number> {
  const db = await abrir();
  return db.countFromIndex("pendientes", "por-empresa", empresaId);
}

export async function quitarDeCola(id: string): Promise<void> {
  const db = await abrir();
  await db.delete("pendientes", id);
  avisarCambio();
}

/** Pasa un elemento rechazado otra vez a "pendiente" para que la próxima sincronización lo reintente. */
export async function marcarParaReintento(id: string): Promise<void> {
  const db = await abrir();
  const it = await db.get("pendientes", id);
  if (!it) return;
  await db.put("pendientes", { ...it, estado: "pendiente" });
  avisarCambio();
}

export interface ResultadoSync {
  sincronizados: number;
  rechazados: number;
  sinRed: boolean;
  /** Mensajes de los rechazos (para mostrar al usuario). */
  errores: string[];
}

const VACIO: ResultadoSync = { sincronizados: 0, rechazados: 0, sinRed: false, errores: [] };
let enCurso: Promise<ResultadoSync> | null = null;

async function ejecutar(empresaId: string, guardar: (it: ItemCola) => Promise<unknown>): Promise<ResultadoSync> {
  const res: ResultadoSync = { sincronizados: 0, rechazados: 0, sinRed: false, errores: [] };
  const db = await abrir();
  const items = (await listarCola(empresaId)).filter((i) => i.estado === "pendiente");
  for (const it of items) {
    try {
      await guardar(it);
      await db.delete("pendientes", it.id);
      res.sincronizados++;
    } catch (e) {
      if (esErrorRed(e)) {
        res.sinRed = true;
        break;
      }
      const msg = mensajeError(e);
      await db.put("pendientes", { ...it, estado: "error", intentos: it.intentos + 1, ultimoError: msg });
      res.rechazados++;
      res.errores.push(msg);
    }
  }
  if (res.sincronizados || res.rechazados) avisarCambio();
  return res;
}

/**
 * Envía a Supabase los gastos pendientes de la empresa. `guardar` debe ser idempotente (usar `it.id`).
 * Seguro ante llamadas simultáneas (misma pestaña o varias pestañas, con Web Locks si existen).
 */
export function sincronizarCola(empresaId: string, guardar: (it: ItemCola) => Promise<unknown>): Promise<ResultadoSync> {
  if (!colaDisponible()) return Promise.resolve(VACIO);
  if (enCurso) return enCurso;
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  const tarea = locks
    ? locks.request(NOMBRE_LOCK, { ifAvailable: true }, (lock) => (lock ? ejecutar(empresaId, guardar) : Promise.resolve(VACIO)))
    : ejecutar(empresaId, guardar);
  enCurso = Promise.resolve(tarea).finally(() => {
    enCurso = null;
  });
  return enCurso;
}
