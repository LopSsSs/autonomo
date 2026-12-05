import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { esTextoUtil, extraerTextoPdf, motorTextoPdf } from "@/lib/scanner/texto-pdf";
import { parseTicket } from "@/lib/scanner/parse-ticket";

// En Node se usa la versión «legacy» de pdfjs (sin worker del navegador).
const cargarNode = () => import("pdfjs-dist/legacy/build/pdf.mjs") as unknown as Promise<typeof import("pdfjs-dist")>;

async function pdfConTexto(lineas: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  lineas.forEach((l, i) => p.drawText(l, { x: 50, y: 780 - i * 20, size: 11, font: f }));
  return doc.save();
}

describe("Texto nativo de PDF antes del OCR", () => {
  it("extrae las líneas de una factura digital y parseTicket obtiene el total", async () => {
    const bytes = await pdfConTexto([
      "Suministros Ejemplo SL  CIF B12345674",
      "Factura F-2026-0042  Fecha 14/03/2026",
      "Base imponible 100,00",
      "IVA 21% 21,00",
      "TOTAL 121,00 EUR",
    ]);
    const { texto, paginas } = await extraerTextoPdf(bytes, cargarNode);
    expect(paginas).toBe(1);
    expect(texto).toContain("TOTAL 121,00");
    expect(esTextoUtil(texto)).toBe(true);
    expect(parseTicket(texto).total).toBe(121);
  });

  it("un PDF sin capa de texto (escaneo) no es útil y el motor devuelve null", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const r = await motorTextoPdf(cargarNode).leer(new Blob([new Uint8Array(await doc.save())]));
    expect(r).toBeNull();
  });

  it("un fichero dañado no rompe: devuelve null", async () => {
    expect(await motorTextoPdf(cargarNode).leer(new Blob([new Uint8Array([1, 2, 3])]))).toBeNull();
  });

  it("esTextoUtil exige texto suficiente y alguna cifra", () => {
    expect(esTextoUtil("")).toBe(false);
    expect(esTextoUtil("solo letras sin ninguna cifra en todo este texto largo de prueba")).toBe(false);
  });
});
