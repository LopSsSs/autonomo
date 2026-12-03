/** Exportación de libros registro y paquete para la gestoría. Punto de entrada: `@/lib/export`. */
export * from "./libros";
export { aCsv, blobCsv, celdaCsv, fechaCsv, numeroCsv, BOM, SEPARADOR } from "./csv";
export { generarXlsx, blobXlsx, MIME_XLSX, type MetaLibros } from "./xlsx";
export {
  generarPaqueteGestoria,
  nombreGasto,
  nombreFactura,
  nombreUnico,
  ARCHIVO_LIBROS,
  CARPETA_FACTURAS,
  CARPETA_GASTOS,
  type ArchivoFactura,
  type ArchivoGasto,
  type ContenidoArchivo,
  type OpcionesPaquete,
  type ResultadoPaquete,
} from "./zip";
export { descargarBlob } from "./descarga";
