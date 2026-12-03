import { r2 } from "@/lib/utils";
import { parseNum, recargoPorIva, type Linea, type LineaForm, type TipoOperacion } from "./tipos";

/**
 * Cálculo de vista previa: espejo de `trg_linea_calcular` (0002_fiscal.sql).
 * La base de datos es la verdad: tras guardar se recargan los importes que calcula el trigger.
 */

/** Redondeo a 2 decimales "mitad alejándose de cero" (igual que `round()` de PostgreSQL, también con negativos). */
export function rd(n: number): number {
  return n < 0 ? -r2(-n) : r2(n);
}

export type LineaCalculada = {
  base: number;
  cuotaIva: number;
  cuotaRecargo: number;
  retencion: number;
  total: number;
  ivaPct: number;
  recargoPct: number;
  sinIva: boolean;
};

export function calcularLinea(l: LineaForm): LineaCalculada {
  const sinIva = l.exento || l.tipo_operacion !== "general";
  const ivaPct = sinIva ? 0 : l.iva;
  const recargoPct = sinIva || !l.recargo ? 0 : recargoPorIva(ivaPct);
  const base = rd(parseNum(l.cantidad) * parseNum(l.precio) * (1 - parseNum(l.descuento) / 100));
  const cuotaIva = sinIva ? 0 : rd((base * ivaPct) / 100);
  const cuotaRecargo = rd((base * recargoPct) / 100);
  const retencion = rd((base * l.irpf) / 100);
  return { base, cuotaIva, cuotaRecargo, retencion, total: rd(base + cuotaIva + cuotaRecargo - retencion), ivaPct, recargoPct, sinIva };
}

/**
 * Valor de `recargo_eq_pct` a enviar: `null` (automático según el cliente) o explícito si difiere del cliente.
 * El trigger sobrescribe `recargo_eq_pct` con el valor calculado, por eso el formulario guarda solo un booleano.
 */
export function recargoParaGuardar(l: LineaForm, clienteRecargo: boolean): number | null {
  if (l.recargo === clienteRecargo) return null;
  if (!l.recargo) return 0;
  return recargoPorIva(l.exento || l.tipo_operacion !== "general" ? 0 : l.iva);
}

export type DesgloseIva = { clave: string; etiqueta: string; ivaPct: number; base: number; cuota: number; recargoPct: number; recargo: number };
export type Totales = {
  base: number;
  iva: number;
  recargo: number;
  retencion: number;
  total: number;
  desglose: DesgloseIva[];
};

const ETIQUETA_OP: Record<TipoOperacion, string> = {
  general: "IVA",
  exento: "Exenta",
  intracomunitaria_roi: "Intracomunitaria (ROI)",
  inversion_sujeto_pasivo: "Inversión del sujeto pasivo",
  no_sujeto: "No sujeta",
};

type ItemTotales = {
  base: number;
  cuotaIva: number;
  cuotaRecargo: number;
  retencion: number;
  ivaPct: number;
  exento: boolean;
  tipo_operacion: TipoOperacion;
  recargoPct: number;
};

/** Totales y desglose por tipo de IVA a partir de importes ya calculados (líneas de la BD o de la vista previa). */
export function totalesDesde(items: ItemTotales[]): Totales {
  const mapa = new Map<string, DesgloseIva>();
  let base = 0, iva = 0, recargo = 0, retencion = 0;
  for (const it of items) {
    base += it.base; iva += it.cuotaIva; recargo += it.cuotaRecargo; retencion += it.retencion;
    const sinIva = it.exento || it.tipo_operacion !== "general";
    const op: TipoOperacion = it.tipo_operacion === "general" && it.exento ? "exento" : it.tipo_operacion;
    const clave = sinIva ? `op:${op}` : `iva:${it.ivaPct}:${it.recargoPct}`;
    const etiqueta = sinIva ? ETIQUETA_OP[op] : `IVA ${it.ivaPct} %`;
    const cur = mapa.get(clave) ?? { clave, etiqueta, ivaPct: sinIva ? 0 : it.ivaPct, base: 0, cuota: 0, recargoPct: it.recargoPct, recargo: 0 };
    cur.base = rd(cur.base + it.base);
    cur.cuota = rd(cur.cuota + it.cuotaIva);
    cur.recargo = rd(cur.recargo + it.cuotaRecargo);
    mapa.set(clave, cur);
  }
  const desglose = [...mapa.values()].sort((a, b) => b.ivaPct - a.ivaPct || a.clave.localeCompare(b.clave));
  return { base: rd(base), iva: rd(iva), recargo: rd(recargo), retencion: rd(retencion), total: rd(base + iva + recargo - retencion), desglose };
}

export function totalesForm(lineas: LineaForm[]): Totales {
  return totalesDesde(
    lineas.map((l) => {
      const c = calcularLinea(l);
      return { base: c.base, cuotaIva: c.cuotaIva, cuotaRecargo: c.cuotaRecargo, retencion: c.retencion, ivaPct: c.ivaPct, exento: l.exento, tipo_operacion: l.tipo_operacion, recargoPct: c.recargoPct };
    }),
  );
}

/** Totales de líneas ya guardadas (importes calculados por la BD). */
export function totalesLineas(lineas: Linea[]): Totales {
  return totalesDesde(
    lineas.map((l) => ({
      base: Number(l.base), cuotaIva: Number(l.cuota_iva), cuotaRecargo: Number(l.cuota_recargo), retencion: Number(l.retencion),
      ivaPct: Number(l.iva_pct), exento: l.exento, tipo_operacion: l.tipo_operacion, recargoPct: Number(l.recargo_eq_pct ?? 0),
    })),
  );
}
