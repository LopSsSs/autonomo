/**
 * Puente tipado a los módulos de «Decenal Envíos» (CommonJS, probados en la campaña real): SMTP, IMAP y Gemini.
 * Se copian tal cual en ./legacy para no reescribir lo que ya funciona; aquí solo se declaran sus tipos.
 */
import { createRequire } from "node:module";

const requerir = createRequire(import.meta.url);

export type ResultadoSmtp = { simulado: boolean; codigo: string; respuesta: string; messageId: string | null };

export type CorreoBuzon = {
  uid: number; messageId: string; inReplyTo: string; references: string[]; email: string; nombre: string;
  responderA: string; para: string[]; asunto: string; fecha: string; texto: string; propio: string;
  soloHtml: boolean; automatico: boolean; verificado: boolean; deLaApp: boolean;
};

type Motor = {
  enviarCorreo(o: { para: string; asunto: string; cuerpo: string }): Promise<ResultadoSmtp>;
  enviarRespuesta(o: {
    para: string; asunto: string; cuerpo: string; inReplyTo?: string; references?: string[]; cuentaPropia?: string; dominioPropio?: string;
  }): Promise<ResultadoSmtp>;
  modoReal(): boolean;
};

type Buzon = {
  leerBuzon(o?: { dias?: number }): Promise<{ recibidos: CorreoBuzon[]; enviados: CorreoBuzon[]; carpetaEnviados: string | null }>;
  leerMarcas(o?: { dias?: number }): Promise<Map<string, { leido: boolean; respondido: boolean }>>;
  citasNuestras(texto: string, cuentaPropia: string): { nuestro: string; cliente: string }[];
  imapConfigurado(): boolean;
  /** Mueve mensajes de INBOX a la Papelera (recuperables). Nunca borra definitivamente. */
  moverAPapelera(uids: number[]): Promise<number>;
};

export type PropuestaIa = { cuerpo: string; necesitaHumano: boolean; motivo: string; clasificacion: string; seguimiento: string };

type Ia = {
  limpiarContactos(lista: { nombre: string; empresa: string }[]): Promise<{ contactos: { nombre: string; empresa: string }[]; fuente: string; aviso?: string }>;
  detectarBaja(texto: string): Promise<{ fuente: string; esBaja: boolean; confianza: number; motivo: string }>;
  proponerRespuesta(o: {
    correo: { nombre: string; asunto: string; propio: string; texto: string };
    ejemplos?: { cliente: string; respuesta: string }[]; conocimiento?: string[];
    variar?: boolean; corregir?: string[];
  }): Promise<PropuestaIa>;
  RE_BAJA_LOCAL: RegExp;
};

export const motor = requerir("./legacy/envio-seguro.js") as Motor;
export const buzon = requerir("./legacy/buzon.js") as Buzon;
export const ia = requerir("./legacy/ia-gemini.js") as Ia;

/** Errores en los que es seguro que el correo NO salió (misma lista que «Decenal Envíos»). */
const ERRORES_SIN_ENVIO = new Set(["EAUTH", "EDNS", "EENVELOPE", "ETLS", "EVALIDACION"]);
export function seguroQueNoSalio(err: unknown): boolean {
  const e = (typeof err === "object" && err !== null ? err : {}) as { code?: unknown; command?: unknown };
  return ERRORES_SIN_ENVIO.has(String(e.code)) || e.command === "CONN";
}
