/**
 * Carga de datos fiscales desde Supabase (solo lectura, por RLS). Se traen el año seleccionado y los
 * cuatro anteriores: alimentan la regla del 70 %, las cuotas de IVA a compensar (4 años, art. 99.Cinco LIVA)
 * y las facturas originales de las rectificativas por sustitución.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BienLibro, FacturaLibro } from "@/lib/export";
import type { GastoIVA, LineaFactura, TipoDocGasto, TipoOperacion, TipoRetencion } from "@/lib/fiscal";
import { errMsg, traerTodo } from "@/features/panel/comun";
import type { CuotaFila, DatosFiscales, GastoConArchivo } from "./calculos";

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const COLS_LINEA = "base,iva_pct,cuota_iva,recargo_eq_pct,cuota_recargo,irpf_pct,retencion,tipo_operacion,exento,epigrafe_id";

type DocFila = {
  id: string;
  numero_completo: string | null;
  tipo: "factura" | "rectificativa";
  fecha_emision: string | null;
  receptor_nif: string | null;
  receptor_nombre: string | null;
  hash_actual: string | null;
  rectifica_a_id: string | null;
  tipo_rectificativa: "S" | "I" | null;
};
type LineaFila = {
  documento_id: string;
  base: number;
  iva_pct: number;
  cuota_iva: number;
  recargo_eq_pct: number | null;
  cuota_recargo: number;
  irpf_pct: number;
  retencion: number;
  tipo_operacion: TipoOperacion;
  exento: boolean;
  epigrafe_id: string | null;
};
type GastoFila = {
  id: string;
  fecha: string;
  proveedor_nif: string | null;
  proveedor_nombre: string | null;
  numero_factura: string | null;
  tipo_documento: TipoDocGasto;
  categoria: string;
  base_imponible: number;
  cuota_iva: number;
  recargo_eq: number;
  retencion_irpf: number;
  total: number;
  deducible_pct: number;
  deducible_irpf_pct: number | null;
  operacion: TipoOperacion | null;
  iva_deducible: boolean;
  afecto_actividad: boolean;
  tipo_retencion: TipoRetencion;
  es_bien_inversion: boolean;
  metodo_pago: string | null;
  archivo_path: string | null;
};
type GastoIvaFila = { gasto_id: string; iva_pct: number; base: number; cuota: number };
type BienFila = {
  id: string;
  descripcion: string;
  fecha_adquisicion: string;
  valor_adquisicion: number;
  valor_residual: number;
  vida_util_anios: number;
  coef_amortizacion_pct: number | null;
  iva_soportado: number;
  nif_proveedor: string | null;
  numero_factura: string | null;
  fecha_baja: string | null;
};

export async function cargarDatosFiscales(sb: SupabaseClient, empresaId: string, anio: number): Promise<DatosFiscales> {
  const desde = `${anio - 4}-01-01`;
  const hasta = `${anio}-12-31`;

  const [docs, gastosFilas, epigrafes, bienesFilas, cuotasFilas] = await Promise.all([
    traerTodo<DocFila & { documento_lineas: Omit<LineaFila, "documento_id">[] | null }>((d, h) =>
      sb.from("documentos").select(`id,numero_completo,tipo,fecha_emision,receptor_nif,receptor_nombre,hash_actual,rectifica_a_id,tipo_rectificativa,documento_lineas(${COLS_LINEA})`)
        .eq("empresa_id", empresaId).in("tipo", ["factura", "rectificativa"]).not("emitido_at", "is", null)
        .neq("estado", "anulada") // una factura anulada (registro de anulación VERI*FACTU) no computa en 303/130/347
        .gte("fecha_emision", desde).lte("fecha_emision", hasta).order("id").range(d, h),
    ),
    traerTodo<GastoFila & { gastos_iva: Omit<GastoIvaFila, "gasto_id">[] | null }>((d, h) =>
      sb.from("gastos")
        .select("id,fecha,proveedor_nif,proveedor_nombre,numero_factura,tipo_documento,categoria,base_imponible,cuota_iva,recargo_eq,retencion_irpf,total,deducible_pct,deducible_irpf_pct,operacion,iva_deducible,afecto_actividad,tipo_retencion,es_bien_inversion,metodo_pago,archivo_path,gastos_iva(iva_pct,base,cuota)")
        .eq("empresa_id", empresaId).eq("validado", true).gte("fecha", desde).lte("fecha", hasta).order("id").range(d, h),
    ),
    traerTodo<{ id: string; tipo: string }>((d, h) => sb.from("epigrafes_iae").select("id,tipo").eq("empresa_id", empresaId).order("id").range(d, h)),
    traerTodo<BienFila>((d, h) =>
      sb.from("bienes_inversion")
        .select("id,descripcion,fecha_adquisicion,valor_adquisicion,valor_residual,vida_util_anios,coef_amortizacion_pct,iva_soportado,nif_proveedor,numero_factura,fecha_baja")
        .eq("empresa_id", empresaId).order("id").range(d, h),
    ),
    traerTodo<{ periodo: string; importe: number }>((d, h) =>
      sb.from("cuotas_autonomo").select("periodo,importe").eq("empresa_id", empresaId)
        .gte("periodo", `${anio}-01-01`).lte("periodo", hasta).order("periodo").range(d, h),
    ),
  ]);

  // Líneas e IVA de gastos llegan embebidos en la misma respuesta (antes: segunda ronda por lotes de 80 ids).
  const lineas: LineaFila[] = docs.flatMap((d) => (d.documento_lineas ?? []).map((l) => ({ ...l, documento_id: d.id })));
  const ivas: GastoIvaFila[] = gastosFilas.flatMap((g) => (g.gastos_iva ?? []).map((i) => ({ ...i, gasto_id: g.id })));

  // Un epígrafe empresarial/agrícola/ganadero no cuenta para la regla del 70 % (solo los profesionales).
  const esProfesional = new Map(epigrafes.map((e) => [e.id, e.tipo === "profesional"]));

  const lineasPorDoc = new Map<string, LineaFactura[]>();
  for (const l of lineas) {
    const lista = lineasPorDoc.get(l.documento_id) ?? [];
    lista.push({
      base: n(l.base),
      iva_pct: n(l.iva_pct),
      cuota_iva: n(l.cuota_iva),
      recargo_eq_pct: l.recargo_eq_pct === null ? null : n(l.recargo_eq_pct),
      cuota_recargo: n(l.cuota_recargo),
      irpf_pct: n(l.irpf_pct),
      retencion: n(l.retencion),
      tipo_operacion: l.tipo_operacion,
      exento: l.exento,
      profesional: l.epigrafe_id ? (esProfesional.get(l.epigrafe_id) ?? true) : true,
    });
    lineasPorDoc.set(l.documento_id, lista);
  }

  const facturas: FacturaLibro[] = docs
    .filter((d) => d.fecha_emision)
    .map((d) => ({
      id: d.id,
      numero: d.numero_completo ?? d.id.slice(0, 8),
      fecha: (d.fecha_emision as string).slice(0, 10),
      tipo: d.tipo,
      receptor_nif: d.receptor_nif,
      receptor_nombre: d.receptor_nombre,
      lineas: lineasPorDoc.get(d.id) ?? [],
      hash: d.hash_actual,
      rectifica_a_id: d.rectifica_a_id,
      tipo_rectificativa: d.tipo === "rectificativa" ? d.tipo_rectificativa : null,
    }));

  const ivasPorGasto = new Map<string, GastoIVA[]>();
  for (const i of ivas) {
    const lista = ivasPorGasto.get(i.gasto_id) ?? [];
    lista.push({ iva_pct: n(i.iva_pct), base: n(i.base), cuota: n(i.cuota) });
    ivasPorGasto.set(i.gasto_id, lista);
  }

  const gastos: GastoConArchivo[] = gastosFilas.map((g) => ({
    id: g.id,
    fecha: g.fecha.slice(0, 10),
    proveedor_nif: g.proveedor_nif,
    proveedor_nombre: g.proveedor_nombre,
    numero_factura: g.numero_factura,
    tipo_documento: g.tipo_documento,
    categoria: g.categoria,
    base_imponible: n(g.base_imponible),
    cuota_iva: n(g.cuota_iva),
    recargo_eq: n(g.recargo_eq),
    retencion_irpf: n(g.retencion_irpf),
    total: n(g.total),
    deducible_pct: n(g.deducible_pct),
    deducible_irpf_pct: g.deducible_irpf_pct === null || g.deducible_irpf_pct === undefined ? null : n(g.deducible_irpf_pct),
    operacion: g.operacion ?? "general",
    iva_deducible: g.iva_deducible,
    afecto_actividad: g.afecto_actividad,
    tipo_retencion: g.tipo_retencion,
    es_bien_inversion: g.es_bien_inversion,
    metodo_pago: g.metodo_pago,
    ivas: ivasPorGasto.get(g.id) ?? [],
    archivo_path: g.archivo_path,
  }));

  const bienes: BienLibro[] = bienesFilas.map((b) => ({
    id: b.id,
    descripcion: b.descripcion,
    fechaAdquisicion: b.fecha_adquisicion.slice(0, 10),
    valorAdquisicion: n(b.valor_adquisicion),
    valorResidual: n(b.valor_residual),
    vidaUtilAnios: n(b.vida_util_anios),
    coefPct: b.coef_amortizacion_pct === null ? null : n(b.coef_amortizacion_pct),
    fechaBaja: b.fecha_baja ? b.fecha_baja.slice(0, 10) : null,
    ivaSoportado: n(b.iva_soportado),
    nifProveedor: b.nif_proveedor,
    numeroFactura: b.numero_factura,
  }));

  const cuotas: CuotaFila[] = cuotasFilas.map((c) => ({ periodo: c.periodo.slice(0, 10), importe: n(c.importe) }));
  return { facturas, gastos, bienes, cuotas };
}

/** Mensaje legible si falla la carga. */
export function mensajeError(e: unknown): string {
  return errMsg(e);
}

/** Descarga un archivo de un bucket privado; null si no existe o no hay permiso. */
export async function descargarDeStorage(sb: SupabaseClient, bucket: "tickets" | "pdfs", ruta: string): Promise<Blob | null> {
  try {
    const { data, error } = await sb.storage.from(bucket).download(ruta);
    return error ? null : data;
  } catch {
    return null;
  }
}
