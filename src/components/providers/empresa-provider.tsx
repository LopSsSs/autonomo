"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";

export type Empresa = {
  id: string; nif: string; razon_social: string; nombre_comercial: string | null;
  direccion: string | null; cp: string | null; ciudad: string | null; provincia: string | null;
  email: string | null; telefono: string | null; iban: string | null; logo_path: string | null;
  regimen: "autonomo" | "sociedad"; recargo_equivalencia: boolean; irpf_defecto: number;
};
export type PerfilFiscal = {
  empresa_id: string; nombre_fiscal: string | null; nif: string | null; domicilio_fiscal: string | null; iban: string | null;
  regimen_ss: "reta" | "pluriactividad" | "tarifa_plana"; tarifa_plana: boolean; base_cotizacion: number | null; cuota_mensual_reta: number;
  fecha_alta_censal: string | null; fecha_alta_actividad: string | null;
  estimacion_irpf: "directa_simplificada" | "directa_normal"; regimen_iva: "general" | "recargo_equivalencia" | "simplificado" | "exento";
  gastos_dificil_justificacion: boolean;
} | null;
/** Rol en la empresa. «asesor» solo lee y exporta (migraciones 0011, 0012 y 0014: lo impone la BD con RLS). */
export type Rol = "owner" | "admin" | "member" | "asesor";
export const ROLES: readonly Rol[] = ["owner", "admin", "member", "asesor"];
export const esRol = (v: unknown): v is Rol => typeof v === "string" && (ROLES as readonly string[]).includes(v);
/** La interfaz oculta las acciones de escritura al asesor (la BD las rechazaría igualmente). */
export const puedeEscribir = (rol: Rol): boolean => rol !== "asesor";
export type Contexto = { userId: string; email: string; rol: Rol; empresa: Empresa; perfil: PerfilFiscal };

const Ctx = React.createContext<(Contexto & { recargar: () => Promise<void> }) | null>(null);

/** Proporciona empresa, perfil fiscal y usuario a todo el árbol privado. */
export function EmpresaProvider({ inicial, children }: { inicial: Contexto; children: React.ReactNode }) {
  const [ctx, setCtx] = React.useState<Contexto>(inicial);
  const recargar = React.useCallback(async () => {
    const sb = createClient();
    const [{ data: e }, { data: p }] = await Promise.all([
      sb.from("empresas").select("*").eq("id", ctx.empresa.id).single(),
      sb.from("perfil_fiscal").select("*").eq("empresa_id", ctx.empresa.id).maybeSingle(),
    ]);
    if (e) setCtx((c) => ({ ...c, empresa: e as Empresa, perfil: (p as PerfilFiscal) ?? null }));
  }, [ctx.empresa.id]);
  const valor = React.useMemo(() => ({ ...ctx, recargar }), [ctx, recargar]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}
export function useEmpresa() {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useEmpresa fuera de EmpresaProvider");
  return c;
}
/** Cliente Supabase de navegador. Todas las consultas pasan por RLS. */
export function useSupabase() {
  return React.useMemo(() => createClient(), []);
}
