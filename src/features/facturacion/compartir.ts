import type { SupabaseClient } from "@supabase/supabase-js";
import type { Empresa } from "@/components/providers/empresa-provider";
import { eur, fechaES, nombreArchivoSeguro } from "@/lib/utils";
import type { DatosExtraPdf } from "@/lib/pdf/documento-pdf";
import { TIPO_LABEL, type Documento, type Linea, type Tercero } from "./tipos";

const SIETE_DIAS = 60 * 60 * 24 * 7;

/** Genera el PDF en el navegador (carga perezosa: @react-pdf/renderer pesa mucho). */
export async function generarPdf(doc: Documento, lineas: Linea[], empresa: Empresa, extra?: DatosExtraPdf): Promise<Blob> {
  const { generarPdfBlob } = await import("@/lib/pdf/documento-pdf");
  return generarPdfBlob(doc, lineas, empresa, extra);
}

export function nombrePdf(doc: Documento): string {
  return `${nombreArchivoSeguro(doc.numero_completo ?? `${TIPO_LABEL[doc.tipo]}-borrador`)}.pdf`;
}

/** Descarga un Blob como archivo. */
export function descargarBlob(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Sube el PDF a Storage (`pdfs/<empresa_id>/<documento_id>.pdf`, upsert) y devuelve una URL firmada de 7 días. */
export async function subirPdfYFirmar(sb: SupabaseClient, empresaId: string, documentoId: string, blob: Blob): Promise<string> {
  const ruta = `${empresaId}/${documentoId}.pdf`;
  const { error } = await sb.storage.from("pdfs").upload(ruta, blob, { upsert: true, contentType: "application/pdf" });
  if (error) throw error;
  const { data, error: e2 } = await sb.storage.from("pdfs").createSignedUrl(ruta, SIETE_DIAS);
  if (e2 || !data?.signedUrl) throw e2 ?? new Error("No se pudo crear el enlace al PDF");
  return data.signedUrl;
}

/** Solo dígitos; añade el prefijo de España (34) a números nacionales de 9 cifras. */
export function telefonoWhatsApp(tel: string | null | undefined): string {
  const d = (tel ?? "").replace(/[^\d+]/g, "");
  const solo = d.startsWith("+") ? d.slice(1) : d.startsWith("00") ? d.slice(2) : d;
  return /^[6789]\d{8}$/.test(solo) ? `34${solo}` : solo;
}

/** Datos de cobro rápido para pegar en el mensaje. */
export function textoCobro(doc: Documento, empresa: Empresa): string {
  const iban = doc.iban_cobro ?? empresa.iban;
  const partes = [`Importe: ${eur(doc.total)}`];
  if (iban) partes.push(`IBAN: ${iban}`);
  partes.push(`Concepto: ${doc.numero_completo ?? TIPO_LABEL[doc.tipo]}`);
  return partes.join("\n");
}

export function mensajeCompartir(doc: Documento, empresa: Empresa, cliente: Tercero | null, urlPdf: string): { asunto: string; cuerpo: string } {
  const nombre = empresa.nombre_comercial || empresa.razon_social;
  const etiqueta = `${TIPO_LABEL[doc.tipo]} ${doc.numero_completo ?? ""}`.trim();
  const asunto = `${etiqueta} de ${nombre}`;
  const saludo = cliente?.nombre ? `Hola ${cliente.nombre},` : "Hola,";
  const lineas = [
    saludo,
    "",
    `Te envío ${doc.tipo === "albaran" ? "el" : doc.tipo === "presupuesto" ? "el" : "la"} ${etiqueta.toLowerCase()} con fecha ${fechaES(doc.fecha_emision)} por un total de ${eur(doc.total)}.`,
    "",
    "Puedes descargar el PDF aquí (enlace válido 7 días):",
    urlPdf,
  ];
  if (doc.tipo === "factura") lineas.push("", "Datos de pago:", textoCobro(doc, empresa));
  lineas.push("", "Un saludo,", nombre);
  return { asunto, cuerpo: lineas.join("\n") };
}

export function enlaceMailto(email: string | null | undefined, asunto: string, cuerpo: string): string {
  return `mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
}

export function enlaceWhatsApp(tel: string | null | undefined, texto: string): string {
  return `https://wa.me/${telefonoWhatsApp(tel)}?text=${encodeURIComponent(texto)}`;
}

/** Abre una URL externa; si el navegador bloquea la ventana (tras una operación asíncrona) navega en la pestaña actual. */
export function abrirExterno(url: string): void {
  const w = window.open(url, "_blank", "noopener,noreferrer");
  if (!w) window.location.href = url;
}
