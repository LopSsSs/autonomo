/** Carga de datos del panel. Cada bloque falla por separado para que el panel siga siendo útil. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { errMsg, traerTodo } from "./comun";
import { gastosDeduciblesPorMes, ingresosPorMes, type FilaCuota, type FilaGasto, type FilaIngreso } from "./calculos";
import { cargarDatosFiscales } from "@/features/fiscal/datos";
import { resumenPanelFiscal } from "@/features/fiscal/calculos";
import type { Trimestre } from "@/lib/fiscal";

export type CobroPendiente = {
  id: string;
  numero_completo: string | null;
  receptor_nombre: string | null;
  tercero_id: string | null;
  fecha_vencimiento: string | null;
  pendiente: number;
  vencida: boolean;
  dias_vencida: number;
};
export type Alerta347 = { origen: "ventas" | "compras"; nif: string; nombre: string | null; acumulado: number; umbral: number; supera: boolean; cerca: boolean };
export type Regla70 = {
  anio_referencia: number;
  ingresos_profesionales: number;
  ingresos_con_retencion: number;
  porcentaje_anterior: number;
  exento_130: boolean;
  porcentaje_actual: number;
};
export type UltimaFactura = {
  id: string;
  numero_completo: string | null;
  tipo: string;
  estado: string;
  fecha_emision: string | null;
  receptor_nombre: string | null;
  total: number;
};

export type DatosPanel = {
  anio: number;
  trim: number;
  ingresosMes: number[];
  gastosMes: number[];
  iva303: number | null;
  cobros: CobroPendiente[];
  alertas347: Alerta347[];
  regla70: Regla70 | null;
  ultimas: UltimaFactura[];
  totalDocumentos: number;
  totalGastos: number;
  avisos: string[];
};

type R<T> = PromiseSettledResult<T>;
type Resp<T> = { data: T | null; error: unknown };

export async function cargarPanel(sb: SupabaseClient, empresaId: string, hoy: Date, autonomo: boolean): Promise<DatosPanel> {
  const anio = hoy.getFullYear();
  const trim = Math.floor(hoy.getMonth() / 3) + 1;
  const desde = `${anio}-01-01`;
  const hasta = `${anio}-12-31`;

  const [rIng, rGas, rCuo, r303, rCob, r70, rUlt, rNDoc, rNGas] = await Promise.allSettled([
    traerTodo<FilaIngreso>((d, h) =>
      sb.from("documentos").select("fecha_emision,base_imponible").eq("empresa_id", empresaId)
        .in("tipo", ["factura", "rectificativa"]).not("emitido_at", "is", null)
        .gte("fecha_emision", desde).lte("fecha_emision", hasta).order("id").range(d, h),
    ),
    traerTodo<FilaGasto>((d, h) =>
      sb.from("gastos").select("fecha,base_imponible,deducible_pct,afecto_actividad,categoria").eq("empresa_id", empresaId)
        .eq("validado", true).gte("fecha", desde).lte("fecha", hasta).order("id").range(d, h),
    ),
    sb.from("cuotas_autonomo").select("periodo,importe,pagada").eq("empresa_id", empresaId).gte("periodo", desde).lte("periodo", hasta),
    // IVA del trimestre y 347 con el motor de /fiscal (fuente única de verdad, cuadra al céntimo).
    cargarDatosFiscales(sb, empresaId, anio),
    traerTodo<CobroPendiente>((d, h) =>
      sb.from("v_cobros_pendientes").select("id,numero_completo,receptor_nombre,tercero_id,fecha_vencimiento,pendiente,vencida,dias_vencida")
        .eq("empresa_id", empresaId).order("fecha_vencimiento", { ascending: true }).order("id").range(d, h),
    ),
    autonomo ? sb.rpc("regla_70", { p_empresa: empresaId, p_anio: anio }) : Promise.resolve({ data: null, error: null }),
    sb.from("documentos").select("id,numero_completo,tipo,estado,fecha_emision,receptor_nombre,total").eq("empresa_id", empresaId)
      .in("tipo", ["factura", "rectificativa"]).not("emitido_at", "is", null)
      .order("fecha_emision", { ascending: false }).order("emitido_at", { ascending: false }).limit(5),
    sb.from("documentos").select("id", { count: "exact", head: true }).eq("empresa_id", empresaId),
    sb.from("gastos").select("id", { count: "exact", head: true }).eq("empresa_id", empresaId),
  ]);

  const avisos: string[] = [];
  const motivo = (r: R<unknown>) => (r.status === "rejected" ? errMsg(r.reason) : "");
  /** Devuelve los datos de una respuesta de Supabase o registra el aviso. */
  function datos<T>(r: R<unknown>, etiqueta: string): T | null {
    if (r.status === "rejected") { avisos.push(`${etiqueta}: ${motivo(r)}`); return null; }
    const v = r.value as Resp<T>;
    if (v.error) { avisos.push(`${etiqueta}: ${errMsg(v.error)}`); return null; }
    return v.data;
  }

  let ingresos: FilaIngreso[] = [];
  if (rIng.status === "fulfilled") ingresos = rIng.value; else avisos.push(`Ingresos: ${motivo(rIng)}`);
  let gastos: FilaGasto[] = [];
  if (rGas.status === "fulfilled") gastos = rGas.value; else avisos.push(`Gastos: ${motivo(rGas)}`);
  const cuotas = datos<FilaCuota[]>(rCuo, "Cuotas de autónomo") ?? [];

  let fiscal: ReturnType<typeof resumenPanelFiscal> | null = null;
  if (r303.status === "fulfilled") fiscal = resumenPanelFiscal(r303.value, anio, trim as Trimestre);
  else avisos.push(`IVA del trimestre: ${motivo(r303)}`);
  let cobros: CobroPendiente[] = [];
  if (rCob.status === "fulfilled") cobros = rCob.value.map((c) => ({ ...c, pendiente: Number(c.pendiente), dias_vencida: Number(c.dias_vencida) }));
  else avisos.push(`Cobros pendientes: ${motivo(rCob)}`);

  const a347: Alerta347[] = fiscal?.alertas347 ?? [];
  const d70 = datos<Regla70[] | Regla70>(r70, "Regla del 70 %");
  const regla70 = Array.isArray(d70) ? (d70[0] ?? null) : d70;
  const ultimas = (datos<UltimaFactura[]>(rUlt, "Últimas facturas") ?? []).map((u) => ({ ...u, total: Number(u.total) }));
  const cuenta = (r: R<unknown>) => (r.status === "fulfilled" ? ((r.value as { count: number | null }).count ?? 0) : 0);

  return {
    anio,
    trim,
    ingresosMes: ingresosPorMes(ingresos, anio),
    gastosMes: gastosDeduciblesPorMes(gastos, cuotas, anio),
    iva303: fiscal ? fiscal.iva303 : null,
    cobros,
    alertas347: a347,
    regla70: regla70 ? {
      ...regla70,
      ingresos_profesionales: Number(regla70.ingresos_profesionales),
      ingresos_con_retencion: Number(regla70.ingresos_con_retencion),
      porcentaje_anterior: Number(regla70.porcentaje_anterior),
      porcentaje_actual: Number(regla70.porcentaje_actual),
    } : null,
    ultimas,
    totalDocumentos: cuenta(rNDoc),
    totalGastos: cuenta(rNGas),
    avisos,
  };
}
