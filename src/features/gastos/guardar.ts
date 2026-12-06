/**
 * Persistencia de gastos en Supabase (cliente): subida del PDF al bucket `tickets`, alta/actualización de
 * `gastos` + `gastos_iva` (una fila por tipo) y alta en `bienes_inversion` cuando procede.
 * `guardarGasto` es idempotente respecto al uuid de cliente: la cola offline puede reintentarlo sin duplicar.
 */
import type { createClient } from "@/lib/supabase/client";
import { ErrorGasto, esErrorRed, mensajeError } from "@/lib/offline/queue";
import { normalizarNif } from "@/lib/nif";
import type { BorradorGasto, OcrGuardado } from "@/lib/scanner/tipos";
import { filaBien, filaGasto, filasIva, rutaArchivo } from "./reglas";

export type Sb = ReturnType<typeof createClient>;

export interface EntradaGuardado {
  /** uuid generado en el cliente (idempotencia). */
  id: string;
  empresaId: string;
  borrador: BorradorGasto;
  pdf: Blob | null;
  paginas: number | null;
  ocr: OcrGuardado | null;
}

interface ErrorSb {
  message?: string;
  code?: string;
  details?: string | null;
}

const BUCKET = "tickets";

/** Traduce un error de Supabase a `ErrorGasto` con un mensaje comprensible. */
function clasificar(e: ErrorSb, porDefecto: string): ErrorGasto {
  const texto = `${e.message ?? ""} ${e.details ?? ""}`;
  if (esErrorRed(e)) return new ErrorGasto("red", "Sin conexión con el servidor");
  if (e.code === "23505" && texto.includes("gastos_dup_uq")) {
    return new ErrorGasto("duplicado", "Ya existe un gasto de ese proveedor con ese número de factura.");
  }
  if (e.code === "23503") return new ErrorGasto("validacion", "No se puede completar: hay datos asociados (por ejemplo, un bien de inversión).");
  if (e.code === "P0001" || e.code === "23514") return new ErrorGasto("validacion", e.message ?? porDefecto);
  return new ErrorGasto("otro", e.message ? `${porDefecto}: ${e.message}` : porDefecto);
}

const redondear3 = (n: number) => Math.round(n * 1000) / 1000;

/** uuid v4 de cliente (idempotencia de la cola offline); `randomUUID` solo existe en contextos seguros. */
export function nuevoUuid(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export async function guardarGasto(sb: Sb, e: EntradaGuardado): Promise<{ yaExistia: boolean; archivoPath: string | null }> {
  const b = e.borrador;
  const path = e.pdf ? rutaArchivo(e.empresaId, b.fecha, e.id) : null;

  let subido = false;
  if (path && e.pdf) {
    const { error } = await sb.storage.from(BUCKET).upload(path, e.pdf, { contentType: "application/pdf", upsert: true });
    if (error) throw clasificar(error, "No se pudo subir el PDF");
    subido = true;
  }
  const limpiarArchivo = async () => {
    if (subido && path) await sb.storage.from(BUCKET).remove([path]);
  };

  const { error: errGasto } = await sb.from("gastos").insert({
    id: e.id,
    empresa_id: e.empresaId,
    ...filaGasto(b),
    archivo_path: path,
    pdf_paginas: e.paginas,
    ocr_json: e.ocr ? { motor: e.ocr.motor, avisos: e.ocr.avisos, texto: e.ocr.texto.slice(0, 20_000), parseo: e.ocr.parseo } : null,
    ocr_modelo: e.ocr?.modelo ?? null,
    ocr_confianza: e.ocr ? redondear3(Math.max(0, Math.min(1, e.ocr.confianza))) : null,
  });
  let yaExistia = false;
  if (errGasto) {
    if (errGasto.code === "23505" && `${errGasto.message} ${errGasto.details ?? ""}`.includes("gastos_pkey")) {
      yaExistia = true; // reintento de un envío que sí llegó: se completan las filas hijas que falten
    } else {
      await limpiarArchivo().catch(() => undefined);
      throw clasificar(errGasto, "No se pudo guardar el gasto");
    }
  }

  const hijaExiste = async (tabla: "gastos_iva" | "bienes_inversion"): Promise<boolean> => {
    const { count, error } = await sb.from(tabla).select("id", { count: "exact", head: true }).eq("gasto_id", e.id);
    if (error) throw clasificar(error, "No se pudo comprobar el gasto");
    return (count ?? 0) > 0;
  };

  try {
    const iva = filasIva(b, e.empresaId, e.id);
    if (iva.length && !(yaExistia && (await hijaExiste("gastos_iva")))) {
      const { error } = await sb.from("gastos_iva").insert(iva);
      if (error) throw clasificar(error, "No se pudo guardar el desglose de IVA");
    }
    const bien = filaBien(b, e.empresaId, e.id);
    if (bien && !(yaExistia && (await hijaExiste("bienes_inversion")))) {
      const { error } = await sb.from("bienes_inversion").insert(bien);
      if (error) throw clasificar(error, "No se pudo dar de alta el bien de inversión");
    }
  } catch (err) {
    if (!yaExistia && !esErrorRed(err)) {
      // Se deshace el alta para no dejar un gasto sin desglose (el borrado en cascada limpia gastos_iva).
      await sb.from("gastos").delete().eq("id", e.id);
      await limpiarArchivo().catch(() => undefined);
    }
    throw err;
  }
  return { yaExistia, archivoPath: path };
}

export interface EntradaActualizar {
  id: string;
  empresaId: string;
  borrador: BorradorGasto;
  /** id de la fila de `bienes_inversion` si ya existe. */
  bienId: string | null;
}

export async function actualizarGasto(sb: Sb, p: EntradaActualizar): Promise<void> {
  const b = p.borrador;
  const { error } = await sb.from("gastos").update(filaGasto(b)).eq("id", p.id).eq("empresa_id", p.empresaId);
  if (error) throw clasificar(error, "No se pudo actualizar el gasto");

  const { error: errDel } = await sb.from("gastos_iva").delete().eq("gasto_id", p.id);
  if (errDel) throw clasificar(errDel, "No se pudo actualizar el desglose de IVA");
  const iva = filasIva(b, p.empresaId, p.id);
  if (iva.length) {
    const { error: errIns } = await sb.from("gastos_iva").insert(iva);
    if (errIns) throw clasificar(errIns, "No se pudo guardar el desglose de IVA");
  }

  const bien = filaBien(b, p.empresaId, p.id);
  if (bien) {
    const { error: errBien } = p.bienId
      ? await sb.from("bienes_inversion").update(bien).eq("id", p.bienId)
      : await sb.from("bienes_inversion").insert(bien);
    if (errBien) throw clasificar(errBien, "No se pudo guardar el bien de inversión");
  } else if (p.bienId) {
    // Ya no es un bien: si quedara la ficha, el importe se deduciría como gasto y además se amortizaría.
    const { error: errQuitar } = await sb.from("bienes_inversion").delete().eq("id", p.bienId);
    if (errQuitar) throw clasificar(errQuitar, "No se pudo quitar el bien de inversión");
  }
}

export async function eliminarGasto(sb: Sb, id: string, archivoPath: string | null): Promise<void> {
  const { error } = await sb.from("gastos").delete().eq("id", id);
  if (error) throw clasificar(error, "No se pudo eliminar el gasto");
  if (archivoPath) await sb.storage.from(BUCKET).remove([archivoPath]);
}

/** Gasto existente con el mismo NIF de proveedor y número de factura (índice único `gastos_dup_uq`). */
export async function buscarDuplicado(
  sb: Sb, empresaId: string, nif: string, numero: string, excluirId?: string,
): Promise<{ id: string; fecha: string; total: number } | null> {
  const nifN = normalizarNif(nif);
  const num = numero.trim();
  if (!nifN || !num) return null;
  let q = sb.from("gastos").select("id,fecha,total").eq("empresa_id", empresaId).ilike("proveedor_nif", nifN).eq("numero_factura", num).limit(1);
  if (excluirId) q = q.neq("id", excluirId);
  const { data, error } = await q;
  if (error || !data?.length) return null;
  const f = data[0]!;
  return { id: f.id as string, fecha: f.fecha as string, total: Number(f.total) };
}

/** URL firmada (5 min) para ver el PDF del gasto. */
export async function urlFirmadaPdf(sb: Sb, path: string): Promise<string> {
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw new Error(mensajeError(error) || "No se pudo generar el enlace al PDF");
  return data.signedUrl;
}
