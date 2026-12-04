/**
 * Identificación del sistema informático de facturación (bloque SistemaInformatico de cada registro).
 * El productor (quien desarrolla el software y firma la declaración responsable) se configura en el servidor:
 *   VERIFACTU_PRODUCTOR_NIF y VERIFACTU_PRODUCTOR_NOMBRE.
 * Sin ellos no se remite nada: la validación previa del XML lo impide (el registro debe identificar al productor real).
 */
import type { SistemaInformatico } from "./xml";

export const SIF_NOMBRE = "Autonomo"; // ≤ 30
export const SIF_ID = "AU"; // ≤ 2
export const SIF_VERSION = "1.0.0"; // debe coincidir con docs/VERIFACTU_DECLARACION_RESPONSABLE.md

export function sistemaInformatico(numeroInstalacion: string, env: Record<string, string | undefined> = process.env): SistemaInformatico {
  return {
    nombreRazon: (env.VERIFACTU_PRODUCTOR_NOMBRE ?? "").trim(),
    nif: (env.VERIFACTU_PRODUCTOR_NIF ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""),
    nombreSistema: SIF_NOMBRE,
    idSistema: SIF_ID,
    version: SIF_VERSION,
    numeroInstalacion,
    soloVerifactu: "N", // el programa puede funcionar en modalidad VERI*FACTU o NO VERI*FACTU
    multiOT: "S", // permite llevar la facturación de varios obligados (varias empresas por cuenta)
    indicadorMultiplesOT: "N", // cada instalación (NumeroInstalacion) corresponde a un único obligado
  };
}
