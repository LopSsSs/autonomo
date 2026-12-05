/**
 * Límite de peticiones para rutas públicas (sin sesión).
 * 1) Real y compartido entre instancias: rpc `limite_peticion` (migración 0017), con la clave resumida en SHA-256.
 * 2) Respaldo si la migración aún no existe o la BD no responde: contador en memoria de la instancia (parcial,
 *    pero nunca deja la ruta sin límite).
 */
import { createHash } from "node:crypto";

export type RpcLimite = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;

const memoria = new Map<string, { inicio: number; n: number }>();
const MAX_CLAVES = 5_000;

/** Clave estable y anónima: nunca se guarda la IP en claro. */
export function claveLimite(ruta: string, ip: string | null): string {
  return createHash("sha256").update(`${ruta}|${ip ?? "sin-ip"}`).digest("hex");
}

/** Contador en memoria por ventana fija (respaldo). Exportado para tests. */
export function dentroLimiteMemoria(clave: string, max: number, ventanaSeg: number, ahora = Date.now()): boolean {
  const e = memoria.get(clave);
  if (!e || ahora - e.inicio >= ventanaSeg * 1000) {
    if (memoria.size >= MAX_CLAVES) memoria.delete(memoria.keys().next().value as string);
    memoria.set(clave, { inicio: ahora, n: 1 });
    return true;
  }
  e.n += 1;
  return e.n <= max;
}

export async function dentroDelLimite(rpc: RpcLimite, clave: string, max: number, ventanaSeg: number): Promise<boolean> {
  try {
    const { data, error } = await rpc("limite_peticion", { p_clave: clave, p_max: max, p_ventana_seg: ventanaSeg });
    if (!error && typeof data === "boolean") return data;
  } catch {
    /* sin BD: respaldo en memoria */
  }
  return dentroLimiteMemoria(clave, max, ventanaSeg);
}

/** Solo tests. */
export function _vaciarLimites() { memoria.clear(); }

type Cabeceras = { get(nombre: string): string | null };
const RE_IP = /^[0-9A-Fa-f:.]{2,45}$/;
const limpiaIp = (v: string | null | undefined) => {
  const s = (v ?? "").trim();
  return RE_IP.test(s) ? s : null;
};

/**
 * IP del cliente difícil de falsificar:
 * 1) `x-nf-client-connection-ip`: la fija el borde de Netlify con la IP real de la conexión (sobrescribe la del cliente).
 * 2) `x-real-ip`.
 * 3) El ÚLTIMO valor de `x-forwarded-for` (lo añade el proxy más cercano). El primero lo puede escribir el atacante.
 * Solo acepta caracteres de una IPv4/IPv6; cualquier otra cosa se trata como «sin IP».
 */
export function ipCliente(h: Cabeceras): string | null {
  const netlify = limpiaIp(h.get("x-nf-client-connection-ip"));
  if (netlify) return netlify;
  const real = limpiaIp(h.get("x-real-ip"));
  if (real) return real;
  const xff = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return limpiaIp(xff[xff.length - 1]);
}
