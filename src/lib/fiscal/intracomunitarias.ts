import type { FacturaEmitida, GastoRecibido, Modelo349, Operacion349, Periodo } from "./types";
import { aCentimos, deCentimos, enTrimestre, normalizaNif } from "./util";

/** Importe trimestral de entregas a partir del cual el 349 pasa a presentarse MENSUALMENTE (art. 81 RIVA). */
export const UMBRAL_349_MENSUAL = 50000;

/**
 * MODELO 349 — resumen de operaciones intracomunitarias (entregas y adquisiciones con ROI):
 *   · clave E = entregas intracomunitarias (facturas emitidas con operación «intracomunitaria_roi»), por NIF-IVA del cliente
 *   · clave A = adquisiciones intracomunitarias (gastos con operación «intracomunitaria_roi»), por NIF-IVA del proveedor
 * Importe = base imponible (sin IVA). Si se indica `periodo` se filtra ese trimestre. Se asume que son BIENES; las
 * prestaciones o adquisiciones de servicios llevan otras claves (S / I) al presentarlo. Las rectificativas restan.
 * Las operaciones sin NIF-IVA no se pueden declarar y se listan aparte.
 */
export function modelo349(facturas: FacturaEmitida[], gastos: GastoRecibido[], periodo?: Periodo): Modelo349 {
  const dentro = (fecha: string) => (periodo ? enTrimestre(fecha, periodo.anio, periodo.trimestre) : true);
  const mapa = new Map<string, { op: Operacion349; c: number }>();
  const sinNif: { op: Operacion349; c: number }[] = [];

  const sumar = (clave: "E" | "A", nifBruto: string | null, nombre: string | null, importeCent: number) => {
    const nif = normalizaNif(nifBruto);
    const nom = (nombre ?? "").trim() || "(sin nombre)";
    if (!nif) {
      sinNif.push({ op: { clave, nif: "", nombre: nom, base: 0 }, c: importeCent });
      return;
    }
    const k = `${clave}|${nif}`;
    let a = mapa.get(k);
    if (!a) {
      a = { op: { clave, nif, nombre: nom, base: 0 }, c: 0 };
      mapa.set(k, a);
    }
    a.c += importeCent;
  };

  for (const f of facturas) {
    if (!dentro(f.fecha)) continue;
    let c = 0;
    for (const l of f.lineas) if (l.tipo_operacion === "intracomunitaria_roi") c += aCentimos(l.base);
    if (c !== 0) sumar("E", f.receptor_nif, f.receptor_nombre, c);
  }
  for (const g of gastos) {
    if (!dentro(g.fecha) || g.operacion !== "intracomunitaria_roi") continue;
    sumar("A", g.proveedor_nif, g.proveedor_nombre, aCentimos(g.base_imponible));
  }

  const cierra = (x: { op: Operacion349; c: number }): Operacion349 => ({ ...x.op, base: deCentimos(x.c) });
  const operaciones = [...mapa.values()].map(cierra).sort((a, b) => a.clave.localeCompare(b.clave) || a.nif.localeCompare(b.nif));
  const sin = sinNif.map(cierra);
  const total = (clave: "E" | "A") => deCentimos(operaciones.filter((o) => o.clave === clave).reduce((s, o) => s + aCentimos(o.base), 0));
  const totalEntregas = total("E");
  const avisos: string[] = [];
  if (sin.length > 0) avisos.push(`${sin.length} operación(es) intracomunitaria(s) sin NIF-IVA del tercero: no se pueden declarar hasta completarlo.`);
  if (totalEntregas > UMBRAL_349_MENSUAL) {
    avisos.push("Las entregas del periodo superan 50.000 €: con ese volumen el 349 se presenta mensualmente. Confírmalo con tu gestoría.");
  }
  if (operaciones.length > 0 || sin.length > 0) avisos.push("Se declaran como bienes (claves E/A). Si son servicios, al presentar el 349 usa las claves S/I.");
  return { periodo: periodo ?? null, operaciones, totalEntregas, totalAdquisiciones: total("A"), sinNif: sin, avisos };
}
