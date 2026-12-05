/**
 * Lectura del TEXTO NATIVO de un PDF (facturas digitales) con pdfjs-dist, antes de recurrir a la IA o al OCR.
 * Es gratis, instantánea, exacta y no envía el documento a ningún servidor. Si el PDF es un escaneo (sin capa de
 * texto) devuelve un texto vacío o pobre y la orquestación pasa al siguiente motor.
 */
import type { MotorLectura, ResultadoOcr } from "./tipos";

type PdfJs = typeof import("pdfjs-dist");
const MAX_PAGINAS = 10;

/** pdfjs (~1 MB) se descarga solo al leer un PDF; el worker va en su propio fichero. */
async function cargarNavegador(): Promise<PdfJs> {
  const m = await import("pdfjs-dist");
  m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return m;
}

/** Extrae el texto de las primeras páginas, respetando los saltos de línea del documento. */
export async function extraerTextoPdf(bytes: Uint8Array, cargar: () => Promise<PdfJs> = cargarNavegador): Promise<{ texto: string; paginas: number }> {
  const pdfjs = await cargar();
  // Copia de los bytes porque pdfjs los transfiere al worker; sin fuentes del sistema ni @font-face del PDF.
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true, useSystemFonts: false }).promise;
  try {
    const partes: string[] = [];
    const n = Math.min(doc.numPages, MAX_PAGINAS);
    for (let i = 1; i <= n; i++) {
      const pagina = await doc.getPage(i);
      const contenido = await pagina.getTextContent();
      let linea = "";
      for (const it of contenido.items) {
        if (!("str" in it)) continue;
        linea += it.str;
        if (it.hasEOL) {
          partes.push(linea.trimEnd());
          linea = "";
        } else if (it.str && !linea.endsWith(" ")) linea += " ";
      }
      if (linea.trim()) partes.push(linea.trimEnd());
      partes.push("");
    }
    return { texto: partes.join("\n").replace(/[ \t]+\n/g, "\n").trim(), paginas: doc.numPages };
  } finally {
    await doc.destroy();
  }
}

/** ¿Hay capa de texto aprovechable? (al menos 40 caracteres alfanuméricos y alguna cifra: un importe o una fecha). */
export function esTextoUtil(texto: string): boolean {
  const alnum = texto.replace(/[^\p{L}\p{N}]/gu, "").length;
  return alnum >= 40 && /\d/.test(texto);
}

/** Motor «texto_pdf»: lee la capa de texto; null si el PDF no la tiene (escaneo) o no se puede abrir. */
export function motorTextoPdf(cargar?: () => Promise<PdfJs>): MotorLectura<Blob> {
  return {
    id: "texto_pdf",
    async leer(pdf: Blob): Promise<ResultadoOcr | null> {
      try {
        const { texto } = await extraerTextoPdf(new Uint8Array(await pdf.arrayBuffer()), cargar);
        if (!esTextoUtil(texto)) return null;
        return { texto, confianza: 0.99, motor: "texto_pdf", modelo: "pdfjs-dist · texto nativo" };
      } catch {
        return null; // cifrado, dañado o sin pdfjs: que lo intente el siguiente motor
      }
    },
  };
}
