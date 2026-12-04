/**
 * Utilidades de servidor para las rutas /api/verifactu/*.
 * El trabajador de la cola usa la clave anónima + un token secreto (VERIFACTU_WORKER_TOKEN) que la base de datos
 * comprueba contra su SHA-256 (tabla vf_worker): no hace falta la clave de servicio de Supabase.
 */
import { createClient as crearCliente } from "@supabase/supabase-js";
import type { Rpc } from "./procesar";

export function tokenTrabajador(): string {
  const t = process.env.VERIFACTU_WORKER_TOKEN;
  if (!t || t.length < 32) throw new Error("Falta configurar VERIFACTU_WORKER_TOKEN en el servidor");
  return t;
}

export function rpcTrabajador(): Rpc {
  const sb = crearCliente(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return (fn, args) => sb.rpc(fn, args);
}

/** Comparación en tiempo constante del token del trabajador recibido en «Authorization: Bearer …». */
export function tokenValido(cabecera: string | null): boolean {
  const esperado = process.env.VERIFACTU_WORKER_TOKEN ?? "";
  const recibido = (cabecera ?? "").replace(/^Bearer\s+/i, "");
  if (esperado.length < 32 || recibido.length !== esperado.length) return false;
  let d = 0;
  for (let i = 0; i < esperado.length; i++) d |= esperado.charCodeAt(i) ^ recibido.charCodeAt(i);
  return d === 0;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
