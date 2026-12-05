/**
 * OCR de tickets y facturas (solo cliente).
 * 0) Si es un PDF digital, se lee su texto nativo (pdfjs-dist) sin IA ni OCR.
 * 1) Si el servidor tiene ANTHROPIC_API_KEY, /api/ocr lee el PDF con la API de Claude (salida estructurada).
 * 2) Si no (501), no hay red o falla, tesseract.js (español) en un Web Worker sobre las imágenes de las páginas.
 * El texto resultante pasa por `parseTicket` (reglas fiscales españolas).
 */
import { parseTicket } from "./parse-ticket";
import { fusionarEstructurado, parseoVacio, type EstructuradoTicket } from "./estructurado";
import type { ResultadoOcr, TicketParseado } from "./tipos";
import { motorTextoPdf } from "./texto-pdf";

export type AlProgreso = (fraccion: number, etiqueta: string) => void;

/* ============================ Tesseract ============================ */

type TessWorker = import("tesseract.js").Worker;

let promesaWorker: Promise<TessWorker> | null = null;
let progresoActual: ((p: number) => void) | null = null;

async function obtenerWorker(): Promise<TessWorker> {
  if (!promesaWorker) {
    promesaWorker = (async () => {
      const { createWorker } = await import("tesseract.js");
      const w = await createWorker("spa", 1, {
        logger: (m) => {
          if (m.status === "recognizing text") progresoActual?.(m.progress);
        },
      });
      await w.setParameters({ preserve_interword_spaces: "1" });
      return w;
    })().catch((e) => {
      promesaWorker = null;
      throw new Error(
        "No se pudo cargar el motor de lectura (la primera vez necesita conexión para descargar el idioma español).",
        { cause: e },
      );
    });
  }
  return promesaWorker;
}

/** Libera el worker (útil al salir de la pantalla de gastos). */
export async function liberarOcr(): Promise<void> {
  const p = promesaWorker;
  promesaWorker = null;
  if (p) await p.then((w) => w.terminate()).catch(() => undefined);
}

export async function reconocerImagenes(imagenes: Blob[], alProgreso?: AlProgreso): Promise<ResultadoOcr> {
  if (imagenes.length === 0) throw new Error("No hay imágenes que leer");
  alProgreso?.(0, "Preparando el lector…");
  const worker = await obtenerWorker();
  const textos: string[] = [];
  let sumaConf = 0;
  for (let i = 0; i < imagenes.length; i++) {
    progresoActual = (p) => alProgreso?.((i + p) / imagenes.length, `Leyendo página ${i + 1} de ${imagenes.length}…`);
    try {
      const { data } = await worker.recognize(imagenes[i]!);
      textos.push(data.text);
      sumaConf += data.confidence;
    } finally {
      progresoActual = null;
    }
  }
  alProgreso?.(1, "Lectura completada");
  return {
    texto: textos.join("\n\n"),
    confianza: Math.max(0, Math.min(1, sumaConf / imagenes.length / 100)),
    motor: "tesseract",
    modelo: "tesseract.js · spa",
  };
}

/* ============================ API de Claude (opcional) ============================ */

let remotoDisponible: boolean | null = null; // null = aún no se sabe

interface RespuestaRemota {
  confianza: number;
  modelo: string;
  estructurado: EstructuradoTicket;
}

async function leerConClaude(pdf: Blob): Promise<RespuestaRemota | null> {
  if (remotoDisponible === false) return null;
  const form = new FormData();
  form.append("file", pdf, "documento.pdf");
  const r = await fetch("/api/ocr", { method: "POST", body: form });
  if (r.status === 501) {
    remotoDisponible = false;
    return null;
  }
  if (!r.ok) throw new Error(`OCR remoto: ${r.status}`);
  remotoDisponible = true;
  return (await r.json()) as RespuestaRemota;
}

/* ============================ Orquestación ============================ */

export interface EntradaOcr {
  /** PDF final con todas las páginas (lo que se subirá a Storage). */
  pdf: Blob;
  /** Imágenes ya mejoradas de las páginas que son fotos (para tesseract). */
  imagenes: Blob[];
  /** Hay páginas que vienen de PDF subidos (tesseract no puede leerlas sin rasterizar). */
  hayPaginasPdf: boolean;
  nifEmpresa: string;
  alProgreso?: AlProgreso;
}

export interface SalidaOcr {
  resultado: ResultadoOcr | null;
  parseado: TicketParseado | null;
  avisos: string[];
}

export async function ejecutarOcr(e: EntradaOcr): Promise<SalidaOcr> {
  const avisos: string[] = [];

  // 0) Texto nativo del PDF (facturas digitales): gratis, exacto y sin salir del dispositivo.
  if (e.hayPaginasPdf) {
    e.alProgreso?.(0.02, "Buscando el texto del PDF…");
    const r = await motorTextoPdf().leer(e.pdf);
    if (r) {
      const parseado = parseTicket(r.texto, { nifEmpresa: e.nifEmpresa });
      if (parseado.total != null) {
        e.alProgreso?.(1, "Lectura completada");
        return { resultado: r, parseado, avisos: parseado.avisos };
      }
    }
  }
  const enLinea = typeof navigator === "undefined" ? true : navigator.onLine;

  if (enLinea && remotoDisponible !== false) {
    try {
      e.alProgreso?.(0.05, "Leyendo el documento con IA…");
      const r = await leerConClaude(e.pdf);
      if (r) {
        const parseado = fusionarEstructurado(parseoVacio(e.nifEmpresa), r.estructurado, e.nifEmpresa);
        parseado.avisos = [...new Set([...(r.estructurado.avisos ?? []), ...parseado.avisos])];
        e.alProgreso?.(1, "Lectura completada");
        return {
          resultado: { texto: "", confianza: r.confianza, motor: "claude", modelo: r.modelo, estructurado: r.estructurado },
          parseado,
          avisos: parseado.avisos,
        };
      }
    } catch {
      avisos.push("La lectura con IA no está disponible ahora; se usa el lector local.");
    }
  }

  if (e.imagenes.length === 0) {
    avisos.push(
      e.hayPaginasPdf
        ? "Los PDF subidos no se pueden leer sin la lectura con IA (servidor sin clave): completa los datos a mano."
        : "No hay imágenes que leer: completa los datos a mano.",
    );
    return { resultado: null, parseado: null, avisos };
  }
  if (e.hayPaginasPdf) avisos.push("Solo se han leído las fotos; las páginas PDF no se leen en local. Revisa los datos.");

  const resultado = await reconocerImagenes(e.imagenes, e.alProgreso);
  const parseado = parseTicket(resultado.texto, { nifEmpresa: e.nifEmpresa });
  return { resultado, parseado, avisos: [...avisos, ...parseado.avisos] };
}
