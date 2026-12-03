import type { BloqueRetencion, GastoRecibido, Modelo111, Modelo115, Periodo } from "./types";
import { aCentimos, deCentimos, enTrimestre, normalizaNif } from "./util";

function filtrar(gastos: GastoRecibido[], periodo?: Periodo): GastoRecibido[] {
  return periodo ? gastos.filter((g) => enTrimestre(g.fecha, periodo.anio, periodo.trimestre)) : gastos;
}

/** Perceptor único: por NIF; sin NIF se cuenta cada gasto como perceptor distinto. */
function claveTercero(g: GastoRecibido): string {
  const nif = normalizaNif(g.proveedor_nif);
  return nif || `sin-nif:${g.id}`;
}

function bloque(gastos: GastoRecibido[]): BloqueRetencion {
  let percepciones = 0;
  let retenciones = 0;
  const perceptores = new Set<string>();
  for (const g of gastos) {
    percepciones += aCentimos(g.base_imponible);
    retenciones += aCentimos(g.retencion_irpf);
    perceptores.add(claveTercero(g));
  }
  return { perceptores: perceptores.size, percepciones: deCentimos(percepciones), retenciones: deCentimos(retenciones) };
}

/**
 * MODELO 111 — retenciones e ingresos a cuenta practicados a terceros (trimestral):
 *   · rendimientos del trabajo (tipo_retencion = 'trabajo')
 *   · actividades profesionales (tipo_retencion = 'profesional')
 *   percepciones = Σ base imponible (sin IVA) ; retenciones = Σ retención de IRPF practicada
 *   a ingresar = retenciones trabajo + retenciones profesionales
 */
export function modelo111(gastos: GastoRecibido[], periodo?: Periodo): Modelo111 {
  const gs = filtrar(gastos, periodo);
  const trabajo = bloque(gs.filter((g) => g.tipo_retencion === "trabajo"));
  const profesionales = bloque(gs.filter((g) => g.tipo_retencion === "profesional"));
  const total = aCentimos(trabajo.retenciones) + aCentimos(profesionales.retenciones);
  return { periodo: periodo ?? null, trabajo, profesionales, totalRetenciones: deCentimos(total), aIngresar: deCentimos(total) };
}

/**
 * MODELO 115 — retenciones por arrendamiento de inmuebles urbanos (trimestral, tipo general 19 %):
 *   base = Σ base imponible de los alquileres (tipo_retencion = 'alquiler') ; retenciones = Σ retención practicada
 */
export function modelo115(gastos: GastoRecibido[], periodo?: Periodo): Modelo115 {
  const gs = filtrar(gastos, periodo).filter((g) => g.tipo_retencion === "alquiler");
  const b = bloque(gs);
  return {
    periodo: periodo ?? null,
    arrendadores: b.perceptores,
    baseRetenciones: b.percepciones,
    retenciones: b.retenciones,
    aIngresar: b.retenciones,
  };
}
