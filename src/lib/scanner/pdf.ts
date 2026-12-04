/** Empaquetado de las páginas escaneadas en UN solo PDF (pdf-lib). Sin DOM: se puede probar en Node. */
/** pdf-lib (~300 kB) se descarga solo al escanear, no al abrir Gastos. */
const pdfLib = () => import("pdf-lib").then((m) => m.PDFDocument);

export type PaginaEntrada =
  | { tipo: "jpeg"; bytes: Uint8Array }
  | { tipo: "pdf"; bytes: Uint8Array };

const ANCHO_A4_PT = 595.28;

/** Número de páginas de un PDF (lanza si está cifrado o dañado). */
export async function contarPaginasPdf(bytes: Uint8Array): Promise<number> {
  const doc = await (await pdfLib()).load(bytes);
  return doc.getPageCount();
}

/**
 * Une imágenes JPEG (una página por imagen, ancho A4 y alto proporcional, así los tickets largos no se recortan)
 * y PDF subidos (se copian todas sus páginas), respetando el orden recibido.
 */
export async function empaquetarPdf(entradas: PaginaEntrada[]): Promise<{ bytes: Uint8Array; paginas: number }> {
  if (entradas.length === 0) throw new Error("No hay páginas que empaquetar");
  const PDFDocument = await pdfLib();
  const doc = await PDFDocument.create();
  doc.setProducer("Autónomo");
  doc.setCreator("Autónomo · Escáner de gastos");
  for (const e of entradas) {
    if (e.tipo === "jpeg") {
      const img = await doc.embedJpg(e.bytes);
      const alto = (ANCHO_A4_PT * img.height) / img.width;
      const pagina = doc.addPage([ANCHO_A4_PT, alto]);
      pagina.drawImage(img, { x: 0, y: 0, width: ANCHO_A4_PT, height: alto });
    } else {
      const origen = await PDFDocument.load(e.bytes);
      const copiadas = await doc.copyPages(origen, origen.getPageIndices());
      copiadas.forEach((p) => doc.addPage(p));
    }
  }
  const bytes = await doc.save();
  return { bytes, paginas: doc.getPageCount() };
}
