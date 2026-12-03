/**
 * Mejora de contraste y nitidez sobre un buffer RGBA (ImageData.data). Función PURA y sin DOM:
 * se puede probar en Node. Pensada para fotos de tickets: estira niveles (percentiles 1-99 de
 * luminancia) y aplica un enfoque suave tipo "unsharp" con los 4 vecinos.
 */

export interface NivelesImagen {
  bajo: number;
  alto: number;
}

/** Luminancia (0-255) de un píxel RGB con pesos Rec. 601. */
function luma(r: number, g: number, b: number): number {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

/** Niveles de negro y blanco (percentiles 1 y 99 del histograma de luminancia). */
export function calcularNiveles(data: Uint8ClampedArray, percentil = 0.01): NivelesImagen {
  const hist = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    hist[Math.round(luma(data[i]!, data[i + 1]!, data[i + 2]!))]!++;
    total++;
  }
  if (total === 0) return { bajo: 0, alto: 255 };
  const objetivo = Math.max(0, Math.floor(total * percentil));
  let acum = 0;
  let bajo = 0;
  for (let v = 0; v < 256; v++) {
    acum += hist[v]!;
    if (acum > objetivo) { bajo = v; break; }
  }
  acum = 0;
  let alto = 255;
  for (let v = 255; v >= 0; v--) {
    acum += hist[v]!;
    if (acum > objetivo) { alto = v; break; }
  }
  return { bajo, alto };
}

/**
 * Modifica `data` en sitio.
 * - `nitidez` 0-1: intensidad del enfoque (0 = sin enfoque).
 * - Si el rango útil es muy estrecho (< 24 niveles, p. ej. imagen casi plana) no se estira, para no amplificar ruido.
 * Devuelve los niveles detectados (útil en tests y depuración).
 */
export function mejorarPixeles(data: Uint8ClampedArray, ancho: number, alto: number, nitidez = 0.6): NivelesImagen {
  const niveles = calcularNiveles(data);
  const rango = niveles.alto - niveles.bajo;
  if (rango >= 24 && (niveles.bajo > 0 || niveles.alto < 255)) {
    const k = 255 / rango;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (data[i]! - niveles.bajo) * k;
      data[i + 1] = (data[i + 1]! - niveles.bajo) * k;
      data[i + 2] = (data[i + 2]! - niveles.bajo) * k;
    }
  }
  const cantidad = Math.max(0, Math.min(1, nitidez)) * 0.35;
  if (cantidad > 0 && ancho >= 3 && alto >= 3) {
    const origen = new Uint8ClampedArray(data);
    const fila = ancho * 4;
    for (let y = 1; y < alto - 1; y++) {
      for (let x = 1; x < ancho - 1; x++) {
        const p = y * fila + x * 4;
        for (let c = 0; c < 3; c++) {
          const i = p + c;
          const centro = origen[i]!;
          const vecinos = origen[i - 4]! + origen[i + 4]! + origen[i - fila]! + origen[i + fila]!;
          data[i] = centro + cantidad * (4 * centro - vecinos);
        }
      }
    }
  }
  return niveles;
}
