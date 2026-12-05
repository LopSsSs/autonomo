/**
 * Roles de la empresa. Módulo sin "use client": lo usan tanto el layout del servidor como los componentes del navegador
 * (una función exportada desde un módulo "use client" no se puede llamar en el servidor).
 */
/** «asesor» solo lee y exporta (migraciones 0011, 0012 y 0014: lo impone la BD con RLS). */
export type Rol = "owner" | "admin" | "member" | "asesor";
export const ROLES: readonly Rol[] = ["owner", "admin", "member", "asesor"];
export const esRol = (v: unknown): v is Rol => typeof v === "string" && (ROLES as readonly string[]).includes(v);
export const puedeEscribir = (rol: Rol): boolean => rol !== "asesor";
