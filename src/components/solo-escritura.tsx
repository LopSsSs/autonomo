"use client";
import * as React from "react";
import { puedeEscribir, useEmpresa } from "@/components/providers/empresa-provider";

/** Muestra su contenido solo a quien puede escribir: el rol «asesor» lee y exporta (la BD lo impone igualmente con RLS). */
export function SoloEscritura({ children }: { children: React.ReactNode }) {
  const { rol } = useEmpresa();
  return puedeEscribir(rol) ? <>{children}</> : null;
}

/** true si el usuario actual puede crear o modificar datos. */
export function usePuedeEscribir(): boolean {
  return puedeEscribir(useEmpresa().rol);
}
