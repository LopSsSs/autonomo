/**
 * Preparación de fotos en el navegador antes de empaquetarlas en el PDF y pasarlas por OCR:
 * corrige la orientación EXIF, reduce a ~1600 px, mejora contraste/nitidez y comprime a JPEG ~0,8.
 * Solo cliente (usa canvas).
 */
import { mejorarPixeles } from "./pixeles";

export const LADO_MAX_PX = 1600;
export const CALIDAD_JPEG = 0.8;

export interface ImagenProcesada {
  blob: Blob;
  ancho: number;
  alto: number;
}

interface FuenteImagen {
  fuente: CanvasImageSource;
  ancho: number;
  alto: number;
  cerrar: () => void;
}

async function cargarFuente(archivo: Blob): Promise<FuenteImagen> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(archivo, { imageOrientation: "from-image" });
      return { fuente: bmp, ancho: bmp.width, alto: bmp.height, cerrar: () => bmp.close() };
    } catch {
      /* formato no soportado por createImageBitmap: se prueba con <img> */
    }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { fuente: img, ancho: img.naturalWidth, alto: img.naturalHeight, cerrar: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("No se pudo leer la imagen. Usa JPG, PNG o WEBP.");
  }
}

export async function procesarImagen(
  archivo: Blob,
  opciones: { maxLado?: number; calidad?: number; mejorar?: boolean } = {},
): Promise<ImagenProcesada> {
  const { maxLado = LADO_MAX_PX, calidad = CALIDAD_JPEG, mejorar = true } = opciones;
  const f = await cargarFuente(archivo);
  try {
    if (f.ancho < 1 || f.alto < 1) throw new Error("La imagen está vacía");
    const escala = Math.min(1, maxLado / Math.max(f.ancho, f.alto));
    const ancho = Math.max(1, Math.round(f.ancho * escala));
    const alto = Math.max(1, Math.round(f.alto * escala));
    const canvas = document.createElement("canvas");
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Tu navegador no permite procesar imágenes");
    ctx.fillStyle = "#ffffff"; // PNG/WEBP con transparencia → fondo blanco
    ctx.fillRect(0, 0, ancho, alto);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(f.fuente, 0, 0, ancho, alto);
    if (mejorar) {
      const datos = ctx.getImageData(0, 0, ancho, alto);
      mejorarPixeles(datos.data, ancho, alto);
      ctx.putImageData(datos, 0, 0);
    }
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", calidad));
    if (!blob) throw new Error("No se pudo comprimir la imagen");
    return { blob, ancho, alto };
  } finally {
    f.cerrar();
  }
}
