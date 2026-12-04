/**
 * Cliente SOAP con autenticación TLS mediante certificado (mTLS). Direcciones tomadas del WSDL oficial
 * SistemaFacturacion.wsdl (servicio sfVerifactu, puertos SistemaVerifactu / SistemaVerifactuPruebas).
 * Solo para el servidor. No se registra nunca el certificado ni la clave.
 */
import https from "node:https";
import type { MaterialCert } from "./cert";

export type Entorno = "produccion" | "pruebas";

export const ENDPOINTS: Record<Entorno, string> = {
  produccion: "https://www1.agenciatributaria.gob.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
  pruebas: "https://prewww1.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
};

export type ResultadoHttp = { status: number; cuerpo: string; ms: number };

export class ErrorTransporte extends Error {
  constructor(msg: string, public readonly ms: number) {
    super(msg);
    this.name = "ErrorTransporte";
  }
}

export type Transporte = (url: string, cuerpo: string, cert: MaterialCert, timeoutMs: number) => Promise<ResultadoHttp>;

/** Transporte real: HTTPS con certificado de cliente; verifica el certificado del servidor (rejectUnauthorized). */
export const transporteHttps: Transporte = (url, cuerpo, cert, timeoutMs) =>
  new Promise((resolve, reject) => {
    const t0 = Date.now();
    const u = new URL(url);
    const req = https.request(
      {
        method: "POST",
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        key: cert.key,
        cert: [cert.cert, ...cert.ca].join("\n"),
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
        headers: {
          "Content-Type": "text/xml; charset=utf-8",
          SOAPAction: '""',
          "Content-Length": Buffer.byteLength(cuerpo, "utf8"),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const trozos: Buffer[] = [];
        res.on("data", (c: Buffer) => trozos.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, cuerpo: Buffer.concat(trozos).toString("utf8"), ms: Date.now() - t0 }));
        res.on("error", (e) => reject(new ErrorTransporte(`Error leyendo la respuesta: ${e.message}`, Date.now() - t0)));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Sin respuesta de la AEAT en ${Math.round(timeoutMs / 1000)} s`)));
    req.on("error", (e) => reject(new ErrorTransporte(e.message, Date.now() - t0)));
    req.end(cuerpo, "utf8");
  });
