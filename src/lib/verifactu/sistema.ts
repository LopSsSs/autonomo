/**
 * Identificación del sistema informático de facturación (bloque SistemaInformatico de cada registro).
 * El productor (quien desarrolla el software y firma la declaración responsable) se configura en el servidor:
 *   VERIFACTU_PRODUCTOR_NIF y VERIFACTU_PRODUCTOR_NOMBRE.
 * Sin ellos no se remite nada: la validación previa del XML lo impide (el registro debe identificar al productor real).
 */
import type { SistemaInformatico } from "./xml";
import { validarNif } from "@/lib/nif";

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
    soloVerifactu: "S", // el programa solo funciona en modalidad VERI*FACTU (no implementa NO VERI*FACTU)
    multiOT: "S", // permite llevar la facturación de varios obligados (varias empresas por cuenta)
    indicadorMultiplesOT: "N", // cada instalación (NumeroInstalacion) corresponde a un único obligado
  };
}

/**
 * Comprueba la identificación del productor antes de remitir. En PRODUCCIÓN exige un NIF español con dígito de
 * control correcto y un nombre (1-120); en pruebas basta con el formato que valida el propio XML.
 * Devuelve la lista de problemas (vacía si todo está bien). Nunca incluye el valor del NIF en el mensaje.
 */
export function problemasProductor(entorno: "produccion" | "pruebas", env: Record<string, string | undefined> = process.env): string[] {
  const p: string[] = [];
  const nombre = (env.VERIFACTU_PRODUCTOR_NOMBRE ?? "").trim();
  const nif = (env.VERIFACTU_PRODUCTOR_NIF ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!nombre) p.push("Falta VERIFACTU_PRODUCTOR_NOMBRE (nombre o razón social del productor del software)");
  else if ([...nombre].length > 120) p.push("VERIFACTU_PRODUCTOR_NOMBRE supera 120 caracteres");
  if (!nif) p.push("Falta VERIFACTU_PRODUCTOR_NIF (NIF del productor del software)");
  else if (entorno === "produccion" && !validarNif(nif).valido) p.push("VERIFACTU_PRODUCTOR_NIF no es un NIF válido (dígito de control incorrecto)");
  return p;
}
