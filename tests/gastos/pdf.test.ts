import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { contarPaginasPdf, empaquetarPdf } from "@/lib/scanner/pdf";

async function pdfDe(paginas: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) doc.addPage([200, 300]);
  return doc.save();
}

describe("empaquetarPdf", () => {
  it("une varios PDF respetando el orden y devuelve un único documento", async () => {
    const { bytes, paginas } = await empaquetarPdf([
      { tipo: "pdf", bytes: await pdfDe(2) },
      { tipo: "pdf", bytes: await pdfDe(1) },
    ]);
    expect(paginas).toBe(3);
    expect(await contarPaginasPdf(bytes)).toBe(3);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  it("falla con una lista vacía", async () => {
    await expect(empaquetarPdf([])).rejects.toThrow();
  });

  it("rechaza un PDF corrupto", async () => {
    await expect(empaquetarPdf([{ tipo: "pdf", bytes: new TextEncoder().encode("no soy un pdf") }])).rejects.toThrow();
  });
});
