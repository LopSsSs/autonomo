// Huella (hash) Veri*factu y URL del QR, espejo en TypeScript de public._emitir_core.
// Especificaciones AEAT: huella v0.1.2 (27/08/2024) y código QR v0.5.0 (10/12/2025).
import { createHash } from "node:crypto";

export type RegistroAltaHuella = {
  idEmisorFactura: string;
  numSerieFactura: string;
  fechaExpedicionFactura: string;
  tipoFactura: string;
  cuotaTotal: string;
  importeTotal: string;
  huellaAnterior: string | null;
  fechaHoraHusoGenRegistro: string;
};

export type RegistroAnulacionHuella = {
  idEmisorFacturaAnulada: string;
  numSerieFacturaAnulada: string;
  fechaExpedicionFacturaAnulada: string;
  huellaAnterior: string | null;
  fechaHoraHusoGenRegistro: string;
};

const par = (campo: string, valor: string | null) => `${campo}=${(valor ?? "").trim()}`;

export function cadenaAlta(r: RegistroAltaHuella): string {
  return [
    par("IDEmisorFactura", r.idEmisorFactura),
    par("NumSerieFactura", r.numSerieFactura),
    par("FechaExpedicionFactura", r.fechaExpedicionFactura),
    par("TipoFactura", r.tipoFactura),
    par("CuotaTotal", r.cuotaTotal),
    par("ImporteTotal", r.importeTotal),
    par("Huella", r.huellaAnterior),
    par("FechaHoraHusoGenRegistro", r.fechaHoraHusoGenRegistro),
  ].join("&");
}

export function cadenaAnulacion(r: RegistroAnulacionHuella): string {
  return [
    par("IDEmisorFacturaAnulada", r.idEmisorFacturaAnulada),
    par("NumSerieFacturaAnulada", r.numSerieFacturaAnulada),
    par("FechaExpedicionFacturaAnulada", r.fechaExpedicionFacturaAnulada),
    par("Huella", r.huellaAnterior),
    par("FechaHoraHusoGenRegistro", r.fechaHoraHusoGenRegistro),
  ].join("&");
}

export function sha256Mayus(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex").toUpperCase();
}

export const huellaAlta = (r: RegistroAltaHuella) => sha256Mayus(cadenaAlta(r));
export const huellaAnulacion = (r: RegistroAnulacionHuella) => sha256Mayus(cadenaAnulacion(r));

const BASES = {
  produccion: "https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/",
  pruebas: "https://prewww2.aeat.es/wlpl/TIKE-CONT/",
} as const;

/** URL del QR de cotejo. El sistema solo funciona en modalidad VERI*FACTU, así que siempre es `ValidarQR`. */
export function urlQr(o: {
  nif: string;
  numSerie: string;
  fecha: string;
  importe: string;
  entorno: "produccion" | "pruebas";
}): string {
  const q = (v: string) => encodeURIComponent(v);
  return `${BASES[o.entorno]}ValidarQR?nif=${q(o.nif)}&numserie=${q(o.numSerie)}&fecha=${q(o.fecha)}&importe=${q(o.importe)}`;
}
