import type { FacturaEmitida, LineaFactura } from "./types";

/** Misma línea con todos los importes cambiados de signo (porcentajes y tipos se conservan). */
function negada(l: LineaFactura): LineaFactura {
  return { ...l, base: -l.base, cuota_iva: -l.cuota_iva, cuota_recargo: -l.cuota_recargo, retencion: -l.retencion };
}

/**
 * Una rectificativa POR SUSTITUCIÓN (tipo «S», RD 1619/2012 art. 15) se emite con los importes FINALES correctos
 * (en positivo) y sustituye por completo a la factura original. Si el motor sumara las dos, ingresos e IVA saldrían duplicados.
 *
 * Para los cálculos de impuestos la sustitución equivale a una rectificativa por diferencias: se le añaden, con la fecha
 * de la propia rectificativa, las líneas de la original con el signo cambiado, de modo que el efecto neto sea
 * «importes nuevos − importes sustituidos». Las rectificativas por diferencias («I») ya vienen como variación y no se tocan.
 *
 * Devuelve las facturas listas para el motor (las originales del listado no se modifican) y los números de las
 * rectificativas S cuya factura original no está entre los datos cargados (no se puede restar: conviene revisarlas).
 */
export function aplicarSustituciones(facturas: FacturaEmitida[]): { facturas: FacturaEmitida[]; sinOriginal: string[] } {
  const porId = new Map(facturas.map((f) => [f.id, f]));
  const sinOriginal: string[] = [];
  const salida = facturas.map((f) => {
    if (f.tipo !== "rectificativa" || f.tipo_rectificativa !== "S" || !f.rectifica_a_id) return f;
    const original = porId.get(f.rectifica_a_id);
    if (!original) {
      sinOriginal.push(f.numero);
      return f;
    }
    return { ...f, lineas: [...f.lineas, ...original.lineas.map(negada)] };
  });
  return { facturas: salida, sinOriginal };
}
