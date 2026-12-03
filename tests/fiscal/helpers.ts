import type { FacturaEmitida, GastoRecibido, LineaFactura } from "@/lib/fiscal";

let contador = 0;

/** Línea de factura coherente: cuota = base × iva / 100 salvo que se indique otra cosa. */
export function linea(base: number, iva_pct = 21, extra: Partial<LineaFactura> = {}): LineaFactura {
  const cuota = Math.round(base * iva_pct) / 100;
  return {
    base,
    iva_pct,
    cuota_iva: cuota,
    cuota_recargo: 0,
    irpf_pct: 0,
    retencion: 0,
    tipo_operacion: "general",
    ...extra,
  };
}

export function factura(fecha: string, lineas: LineaFactura[], extra: Partial<FacturaEmitida> = {}): FacturaEmitida {
  contador += 1;
  return {
    id: `f${contador}`,
    numero: `F-${fecha.slice(0, 4)}-${String(contador).padStart(4, "0")}`,
    fecha,
    tipo: "factura",
    receptor_nif: "B12345678",
    receptor_nombre: "Cliente SL",
    lineas,
    ...extra,
  };
}

/** Gasto con factura completa, afecto y deducible al 100 % por defecto. */
export function gasto(fecha: string, base: number, iva_pct = 21, extra: Partial<GastoRecibido> = {}): GastoRecibido {
  contador += 1;
  const cuota = Math.round(base * iva_pct) / 100;
  return {
    id: `g${contador}`,
    fecha,
    proveedor_nif: "A87654321",
    proveedor_nombre: "Proveedor SA",
    numero_factura: `P-${contador}`,
    tipo_documento: "factura_completa",
    categoria: "otros",
    base_imponible: base,
    cuota_iva: cuota,
    recargo_eq: 0,
    retencion_irpf: 0,
    total: Math.round((base + cuota) * 100) / 100,
    deducible_pct: 100,
    iva_deducible: true,
    afecto_actividad: true,
    tipo_retencion: "ninguna",
    es_bien_inversion: false,
    ivas: [{ iva_pct, base, cuota }],
    ...extra,
  };
}
