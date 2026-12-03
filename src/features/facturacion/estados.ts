import type { Tone } from "@/components/glass";
import { hoyISO } from "@/lib/utils";
import type { Documento, EstadoDoc, TipoDoc } from "./tipos";

export const ESTADO_LABEL: Record<EstadoDoc, string> = {
  borrador: "Borrador",
  enviada: "Emitida",
  aceptada: "Aceptada",
  rechazada: "Rechazada",
  pagada: "Pagada",
  parcialmente_pagada: "Pago parcial",
  vencida: "Vencida",
  anulada: "Anulada",
};

export const ESTADO_TONO: Record<EstadoDoc, Tone> = {
  borrador: "neutral",
  enviada: "info",
  aceptada: "ok",
  rechazada: "bad",
  pagada: "ok",
  parcialmente_pagada: "warn",
  vencida: "bad",
  anulada: "neutral",
};

type EstadoBase = Pick<Documento, "tipo" | "estado" | "fecha_vencimiento" | "emitido_at">;

/** Factura emitida y no cobrada del todo cuyo vencimiento ya pasó: se muestra como vencida aunque la BD aún no la haya marcado. */
export function esVencida(d: EstadoBase): boolean {
  if (d.estado === "vencida") return true;
  if (!d.emitido_at || !d.fecha_vencimiento) return false;
  if (d.tipo !== "factura" && d.tipo !== "rectificativa") return false;
  if (d.estado !== "enviada" && d.estado !== "parcialmente_pagada") return false;
  return d.fecha_vencimiento < hoyISO();
}

export function estadoVisible(d: EstadoBase): EstadoDoc {
  return esVencida(d) ? "vencida" : d.estado;
}

export function etiquetaEstado(tipo: TipoDoc, estado: EstadoDoc): string {
  if (estado === "enviada" && (tipo === "albaran" || tipo === "presupuesto")) return "Emitido";
  return ESTADO_LABEL[estado];
}

export function esFactura(t: TipoDoc): boolean {
  return t === "factura" || t === "rectificativa";
}

/** Conversiones disponibles desde un documento emitido. */
export function conversionesPosibles(t: TipoDoc): TipoDoc[] {
  if (t === "presupuesto") return ["albaran", "factura"];
  if (t === "albaran") return ["factura"];
  return [];
}

/** Estados con los que se puede filtrar en cada pestaña. */
export function estadosDeTipo(t: TipoDoc): EstadoDoc[] {
  if (t === "presupuesto") return ["borrador", "enviada", "aceptada", "rechazada", "anulada"];
  if (t === "albaran") return ["borrador", "enviada", "anulada"];
  return ["borrador", "enviada", "parcialmente_pagada", "pagada", "vencida"];
}
