import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyISO } from "@/lib/utils";
import { recargoParaGuardar } from "./calculo";
import {
  nuevaClave, numTexto, parseNum,
  type Documento, type IrpfPct, type IvaPct, type Linea, type LineaForm, type TipoDoc,
} from "./tipos";

/** Mensaje legible de un error de Supabase/PostgREST (las excepciones de los triggers vienen en `message`). */
export function mensajeError(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) {
    const m = String((e as { message: unknown }).message ?? "").trim();
    if (m) return m;
  }
  return typeof e === "string" && e ? e : "Error inesperado";
}

/** ¿El error de PostgREST indica que la función RPC aún no existe (migración sin aplicar)? */
export function funcionNoExiste(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { code, message } = e as { code?: unknown; message?: unknown };
  return code === "PGRST202" || code === "42883" || (typeof message === "string" && /could not find the function/i.test(message));
}

export type CabeceraForm = {
  tipo: TipoDoc;
  tercero_id: string | null;
  proyecto_id: string | null;
  fecha_emision: string;
  fecha_vencimiento: string;
  forma_pago: string;
  iban_cobro: string;
  notas: string;
  documento_origen_id: string | null;
  rectifica_a_id: string | null;
  motivo_rectificacion: string;
  /** Factura simplificada (F2; R5 si es su rectificativa). Requiere la migración 0018. */
  es_simplificada: boolean;
  /** Rectificativa por sustitución (S) o por diferencias (I). Requiere la migración 0018 para S. */
  tipo_rectificativa: "S" | "I";
};

export function lineaVacia(extra: Partial<LineaForm> = {}): LineaForm {
  return {
    key: nuevaClave(), producto_id: null, epigrafe_id: null, concepto: "", cantidad: "1", precio: "", descuento: "",
    iva: 21, exento: false, tipo_operacion: "general", recargo: false, irpf: 0, ...extra,
  };
}

/** Línea de BD -> línea de formulario. Con `copiar` genera claves nuevas (duplicados y rectificativas). */
export function lineaDesdeDb(l: Linea, opciones: { copiar?: boolean; negar?: boolean } = {}): LineaForm {
  const cantidad = Number(l.cantidad) * (opciones.negar ? -1 : 1);
  return {
    key: opciones.copiar ? nuevaClave() : l.id,
    producto_id: l.producto_id,
    epigrafe_id: l.epigrafe_id,
    concepto: l.concepto,
    cantidad: numTexto(cantidad),
    precio: numTexto(l.precio_unitario),
    descuento: Number(l.descuento_pct) ? numTexto(l.descuento_pct) : "",
    iva: ([21, 10, 4, 0].includes(Number(l.iva_pct)) ? Number(l.iva_pct) : 21) as IvaPct,
    exento: l.exento,
    tipo_operacion: l.tipo_operacion,
    recargo: Number(l.recargo_eq_pct ?? 0) > 0,
    irpf: ([0, 1, 2, 7, 15].includes(Number(l.irpf_pct)) ? Number(l.irpf_pct) : 0) as IrpfPct,
  };
}

/** Guarda un borrador: inserta/actualiza el documento y reemplaza sus líneas (upsert por id + borrado de las eliminadas). */
export async function guardarBorrador(
  sb: SupabaseClient,
  empresaId: string,
  id: string | null,
  cab: CabeceraForm,
  lineas: LineaForm[],
  clienteRecargo: boolean,
): Promise<string> {
  const fila = {
    tercero_id: cab.tercero_id,
    proyecto_id: cab.proyecto_id,
    fecha_emision: cab.fecha_emision || null,
    fecha_vencimiento: cab.fecha_vencimiento || null,
    forma_pago: cab.forma_pago.trim() || null,
    iban_cobro: cab.iban_cobro.replace(/\s+/g, "").toUpperCase() || null,
    notas: cab.notas.trim() || null,
    motivo_rectificacion: cab.tipo === "rectificativa" ? cab.motivo_rectificacion.trim() || null : null,
    // Solo se envían si no son los valores por defecto: así funciona igual antes de aplicar la 0018.
    ...(cab.tipo === "factura" && cab.es_simplificada ? { es_simplificada: true } : {}),
    ...(cab.tipo === "rectificativa" && cab.tipo_rectificativa === "S" ? { tipo_rectificativa: "S" as const } : {}),
  };
  const lineasRpc = lineas.map((l) => ({
    id: l.key,
    producto_id: l.producto_id,
    epigrafe_id: l.epigrafe_id,
    concepto: l.concepto.trim(),
    cantidad: parseNum(l.cantidad),
    precio_unitario: parseNum(l.precio),
    descuento_pct: parseNum(l.descuento),
    iva_pct: l.iva,
    exento: l.exento,
    tipo_operacion: l.tipo_operacion,
    recargo_eq_pct: recargoParaGuardar(l, clienteRecargo),
    irpf_pct: l.irpf,
  }));
  // Camino rápido y atómico (migración 0016): cabecera + líneas en UNA transacción.
  const { data: idRpc, error: eRpc } = await sb.rpc("guardar_borrador_documento", {
    p_empresa: empresaId,
    p_id: id,
    p_doc: { tipo: cab.tipo, documento_origen_id: cab.documento_origen_id, rectifica_a_id: cab.rectifica_a_id, ...fila },
    p_lineas: lineasRpc,
  });
  if (!eRpc && typeof idRpc === "string") return idRpc;
  if (eRpc && !funcionNoExiste(eRpc)) throw eRpc;

  // Respaldo mientras la migración 0016 no esté aplicada: el guardado por pasos de siempre.
  let docId = id;
  if (!docId) {
    const { data, error } = await sb
      .from("documentos")
      .insert({ empresa_id: empresaId, tipo: cab.tipo, documento_origen_id: cab.documento_origen_id, rectifica_a_id: cab.rectifica_a_id, ...fila })
      .select("id")
      .single();
    if (error) throw error;
    docId = (data as { id: string }).id;
  } else {
    const { error } = await sb.from("documentos").update(fila).eq("id", docId);
    if (error) throw error;
  }

  const filas = lineas.map((l, i) => ({
    id: l.key,
    empresa_id: empresaId,
    documento_id: docId,
    orden: i,
    producto_id: l.producto_id,
    epigrafe_id: l.epigrafe_id,
    concepto: l.concepto.trim(),
    cantidad: parseNum(l.cantidad),
    precio_unitario: parseNum(l.precio),
    descuento_pct: parseNum(l.descuento),
    iva_pct: l.iva,
    exento: l.exento,
    tipo_operacion: l.tipo_operacion,
    recargo_eq_pct: recargoParaGuardar(l, clienteRecargo),
    irpf_pct: l.irpf,
  }));
  // Primero se insertan/actualizan las líneas y después se borran las sobrantes: si algo falla, no se pierde nada.
  if (filas.length) {
    const { error } = await sb.from("documento_lineas").upsert(filas, { onConflict: "id" });
    if (error) throw error;
  }
  const { data: existentes, error: e2 } = await sb.from("documento_lineas").select("id").eq("documento_id", docId);
  if (e2) throw e2;
  const claves = new Set(lineas.map((l) => l.key));
  const sobran = ((existentes ?? []) as { id: string }[]).map((x) => x.id).filter((x) => !claves.has(x));
  if (sobran.length) {
    const { error } = await sb.from("documento_lineas").delete().in("id", sobran);
    if (error) throw error;
  }
  return docId;
}

/** Crea un borrador de factura rectificativa vinculado a una factura emitida, con las líneas en negativo. */
export async function crearRectificativa(
  sb: SupabaseClient,
  original: Documento,
  lineasOriginal: Linea[],
  motivo: string,
): Promise<string> {
  if (original.tipo !== "factura" || !original.emitido_at) throw new Error("Solo se rectifican facturas ya emitidas");
  if (!motivo.trim()) throw new Error("Indique el motivo de la rectificación");
  const { data, error } = await sb
    .from("documentos")
    .insert({
      empresa_id: original.empresa_id,
      tipo: "rectificativa",
      tercero_id: original.tercero_id,
      proyecto_id: original.proyecto_id,
      rectifica_a_id: original.id,
      motivo_rectificacion: motivo.trim(),
      fecha_emision: hoyISO(),
      moneda: original.moneda,
      forma_pago: original.forma_pago,
      iban_cobro: original.iban_cobro,
    })
    .select("id")
    .single();
  if (error) throw error;
  const nuevo = (data as { id: string }).id;
  const filas = lineasOriginal.map((l, i) => ({
    empresa_id: original.empresa_id,
    documento_id: nuevo,
    orden: i,
    producto_id: l.producto_id,
    epigrafe_id: l.epigrafe_id,
    concepto: l.concepto,
    cantidad: -Number(l.cantidad),
    precio_unitario: l.precio_unitario,
    descuento_pct: l.descuento_pct,
    iva_pct: l.iva_pct,
    exento: l.exento,
    tipo_operacion: l.tipo_operacion,
    recargo_eq_pct: l.recargo_eq_pct,
    irpf_pct: l.irpf_pct,
  }));
  if (filas.length) {
    const { error: e2 } = await sb.from("documento_lineas").insert(filas);
    if (e2) throw e2;
  }
  return nuevo;
}

export type DocumentoCompleto = { doc: Documento; lineas: Linea[] };

export async function cargarDocumentoCompleto(sb: SupabaseClient, id: string): Promise<DocumentoCompleto | null> {
  const [{ data: d, error: e1 }, { data: ls, error: e2 }] = await Promise.all([
    sb.from("documentos").select("*").eq("id", id).maybeSingle(),
    sb.from("documento_lineas").select("*").eq("documento_id", id).order("orden", { ascending: true }),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  if (!d) return null;
  return { doc: d as Documento, lineas: (ls ?? []) as Linea[] };
}
