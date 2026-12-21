import { TARIFAS_FABRICA } from "./calculo";
import type { TarifasConfig } from "./tipos";

const CLAVE_BASE = "autonomo_tarifas_decenal_v1_";

/** Lee las tarifas y marca guardadas para una empresa (fusionadas con los valores de fábrica). */
export function cargarTarifas(empresaId: string): TarifasConfig {
  if (typeof window === "undefined") return TARIFAS_FABRICA;
  try {
    const raw = window.localStorage.getItem(CLAVE_BASE + empresaId);
    if (!raw) return TARIFAS_FABRICA;
    const parsed = JSON.parse(raw) as Partial<TarifasConfig>;
    return {
      ...TARIFAS_FABRICA,
      ...parsed,
      octPreciosMisiones: {
        ...TARIFAS_FABRICA.octPreciosMisiones,
        ...(parsed.octPreciosMisiones ?? {}),
      },
    };
  } catch {
    return TARIFAS_FABRICA;
  }
}

/** Guarda las tarifas y marca personalizadas para la empresa en localStorage. */
export function guardarTarifas(empresaId: string, config: TarifasConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLAVE_BASE + empresaId, JSON.stringify(config));
  } catch {
    // Silencioso si el almacenamiento local está lleno (ej. logo demasiado pesado)
  }
}

/** Elimina las tarifas personalizadas para restaurar las de fábrica. */
export function restaurarTarifas(empresaId: string): TarifasConfig {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(CLAVE_BASE + empresaId);
    } catch {
      // noop
    }
  }
  return TARIFAS_FABRICA;
}
