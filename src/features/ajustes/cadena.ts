/**
 * Verificación en el navegador de la cadena de auditoría (`audit_log`).
 *
 * La BD calcula, por cada fila:
 *   hash = sha256( coalesce(hash_anterior,'') || empresa_id || entidad || coalesce(entidad_id,'') || accion
 *                  || coalesce(datos_antes::text,'') || coalesce(datos_despues::text,'') || created_at::text )
 * y enlaza cada fila con la anterior de la misma empresa mediante `hash_anterior`.
 *
 * Aquí se comprueban dos cosas independientes:
 *  1. ENLACE: la `hash_anterior` de cada fila coincide con el `hash` de la fila previa (detecta filas borradas o insertadas).
 *  2. HUELLA: se recalcula el SHA-256 con crypto.subtle y se compara con `hash` (detecta contenido alterado).
 * Para reproducir `jsonb::text` hay que respetar el formato de Postgres (claves ordenadas por longitud y luego por bytes,
 * «, » y «: » como separadores, y números tal como se guardaron: 21.00 no es 21), por eso se usa un parser JSON propio
 * que conserva el texto original de los números.
 */
import { sha256Hex } from "@/features/cobros/parsers";

/* ------------------------------------------------------------------ JSON que conserva los números */

export class NumeroRaw {
  constructor(public readonly raw: string) {}
}
export type JsonRaw = null | boolean | string | NumeroRaw | JsonRaw[] | { [clave: string]: JsonRaw };

/** Parser JSON estricto que devuelve los números como `NumeroRaw` (texto original). */
export function parseJsonRaw(texto: string): JsonRaw {
  let i = 0;
  const n = texto.length;
  const ws = () => { while (i < n && (texto[i] === " " || texto[i] === "\n" || texto[i] === "\r" || texto[i] === "\t")) i++; };
  const fallo = (m: string): never => { throw new Error(`JSON no válido en la posición ${i}: ${m}`); };

  function cadena(): string {
    if (texto[i] !== '"') fallo("se esperaba una cadena");
    i++;
    let s = "";
    while (i < n) {
      const c = texto[i++];
      if (c === '"') return s;
      if (c === "\\") {
        const e = texto[i++];
        if (e === "n") s += "\n";
        else if (e === "t") s += "\t";
        else if (e === "r") s += "\r";
        else if (e === "b") s += "\b";
        else if (e === "f") s += "\f";
        else if (e === "u") {
          const hex = texto.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fallo("secuencia \\u incorrecta");
          s += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else s += e;
      } else s += c;
    }
    return fallo("cadena sin cerrar");
  }

  function valor(): JsonRaw {
    ws();
    const c = texto[i];
    if (c === "{") {
      i++;
      const o: { [k: string]: JsonRaw } = {};
      ws();
      if (texto[i] === "}") { i++; return o; }
      for (;;) {
        ws();
        const k = cadena();
        ws();
        if (texto[i++] !== ":") fallo("se esperaba «:»");
        o[k] = valor();
        ws();
        const d = texto[i++];
        if (d === "}") return o;
        if (d !== ",") fallo("se esperaba «,» o «}»");
      }
    }
    if (c === "[") {
      i++;
      const a: JsonRaw[] = [];
      ws();
      if (texto[i] === "]") { i++; return a; }
      for (;;) {
        a.push(valor());
        ws();
        const d = texto[i++];
        if (d === "]") return a;
        if (d !== ",") fallo("se esperaba «,» o «]»");
      }
    }
    if (c === '"') return cadena();
    if (texto.startsWith("true", i)) { i += 4; return true; }
    if (texto.startsWith("false", i)) { i += 5; return false; }
    if (texto.startsWith("null", i)) { i += 4; return null; }
    const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(texto.slice(i, i + 64));
    if (!m) return fallo("valor inesperado");
    i += m[0].length;
    return new NumeroRaw(m[0]);
  }

  const v = valor();
  ws();
  if (i < n) fallo("texto sobrante");
  return v;
}

/* ------------------------------------------------------------------ jsonb::text de Postgres */

const enc = new TextEncoder();

function compararClaves(a: string, b: string): number {
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return ba.length - bb.length;
  for (let k = 0; k < ba.length; k++) if (ba[k] !== bb[k]) return ba[k] - bb[k];
  return 0;
}

function cadenaJson(s: string): string {
  let r = '"';
  for (const c of s) {
    const code = c.charCodeAt(0);
    if (c === '"') r += '\\"';
    else if (c === "\\") r += "\\\\";
    else if (c === "\b") r += "\\b";
    else if (c === "\f") r += "\\f";
    else if (c === "\n") r += "\\n";
    else if (c === "\r") r += "\\r";
    else if (c === "\t") r += "\\t";
    else if (code < 0x20) r += `\\u${code.toString(16).padStart(4, "0")}`;
    else r += c;
  }
  return r + '"';
}

/** Equivalente a `jsonb::text` de Postgres. */
export function jsonbTexto(v: JsonRaw): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return cadenaJson(v);
  if (v instanceof NumeroRaw) return v.raw;
  if (Array.isArray(v)) return `[${v.map(jsonbTexto).join(", ")}]`;
  const claves = Object.keys(v).sort(compararClaves);
  return `{${claves.map((k) => `${cadenaJson(k)}: ${jsonbTexto(v[k])}`).join(", ")}}`;
}

/**
 * `timestamptz::text` con la zona horaria UTC de Supabase:
 * "2026-12-02T14:48:51.123456+00:00" -> "2026-12-02 14:48:51.123456+00".
 */
export function timestamptzTexto(iso: string): string {
  return iso.replace("T", " ").replace(/([+-]\d{2}):00$/, "$1").replace(/Z$/, "+00");
}

/* ------------------------------------------------------------------ verificación */

export type FilaAuditoria = {
  id: number;
  empresa_id: string;
  entidad: string;
  entidad_id: string | null;
  accion: string;
  datos_antes: JsonRaw;
  datos_despues: JsonRaw;
  created_at: string;
  hash_anterior: string | null;
  hash: string;
};

/** Convierte las filas devueltas por PostgREST (ya parseadas con `parseJsonRaw`) en `FilaAuditoria`. */
export function filasDesdeJson(valor: JsonRaw): FilaAuditoria[] {
  if (!Array.isArray(valor)) throw new Error("La respuesta no es una lista de filas");
  const txt = (x: JsonRaw | undefined): string | null => (typeof x === "string" ? x : null);
  return valor.map((v) => {
    const o = v as { [k: string]: JsonRaw };
    return {
      id: Number(o.id instanceof NumeroRaw ? o.id.raw : 0),
      empresa_id: txt(o.empresa_id) ?? "",
      entidad: txt(o.entidad) ?? "",
      entidad_id: txt(o.entidad_id),
      accion: txt(o.accion) ?? "",
      datos_antes: o.datos_antes ?? null,
      datos_despues: o.datos_despues ?? null,
      created_at: txt(o.created_at) ?? "",
      hash_anterior: txt(o.hash_anterior),
      hash: txt(o.hash) ?? "",
    };
  });
}

/** Texto exacto que hashea la BD para una fila. */
export function textoAHashear(f: FilaAuditoria): string {
  return (
    (f.hash_anterior ?? "") + f.empresa_id + f.entidad + (f.entidad_id ?? "") + f.accion +
    (f.datos_antes === null ? "" : jsonbTexto(f.datos_antes)) +
    (f.datos_despues === null ? "" : jsonbTexto(f.datos_despues)) +
    timestamptzTexto(f.created_at)
  );
}

export type FalloCadena = { id: number; tipo: "enlace" | "huella"; detalle: string };
export type ResultadoCadena = {
  total: number;
  enlacesOk: number;
  huellasOk: number;
  fallos: FalloCadena[];
  /** true si desde el primer registro de la empresa hasta el último (no es una ventana parcial). */
  completa: boolean;
};

/**
 * Verifica filas ordenadas por `id` ascendente de UNA empresa.
 * `desdeElPrincipio`: las filas empiezan en el primer registro de la empresa (su `hash_anterior` debe ser nulo).
 */
export async function verificarCadena(filas: FilaAuditoria[], desdeElPrincipio: boolean): Promise<ResultadoCadena> {
  const fallos: FalloCadena[] = [];
  let enlacesOk = 0;
  let huellasOk = 0;
  for (let k = 0; k < filas.length; k++) {
    const f = filas[k];
    if (k === 0) {
      if (desdeElPrincipio) {
        if (f.hash_anterior !== null) fallos.push({ id: f.id, tipo: "enlace", detalle: "El primer registro no debería tener hash anterior: faltan registros previos." });
        else enlacesOk++;
      } else enlacesOk++; // ventana parcial: no hay con qué comparar el enlace inicial
    } else if (f.hash_anterior !== filas[k - 1].hash) {
      fallos.push({ id: f.id, tipo: "enlace", detalle: `No encadena con el registro ${filas[k - 1].id}: falta o se ha insertado algún registro entre ambos.` });
    } else enlacesOk++;

    const calculado = await sha256Hex(textoAHashear(f));
    if (calculado !== f.hash) fallos.push({ id: f.id, tipo: "huella", detalle: "La huella no coincide con el contenido: el registro se ha modificado o no se puede reproducir." });
    else huellasOk++;
  }
  return { total: filas.length, enlacesOk, huellasOk, fallos, completa: desdeElPrincipio };
}
