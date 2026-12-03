import { describe, expect, it } from "vitest";
import { calcularNiveles, mejorarPixeles } from "@/lib/scanner/pixeles";

/** Imagen RGBA gris con una rampa de luminancia entre `desde` y `hasta`. */
function rampa(ancho: number, alto: number, desde: number, hasta: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(ancho * alto * 4);
  const n = ancho * alto;
  for (let i = 0; i < n; i++) {
    const v = desde + ((hasta - desde) * i) / (n - 1);
    data.set([v, v, v, 255], i * 4);
  }
  return data;
}

describe("mejorarPixeles", () => {
  it("estira un contraste pobre hacia el rango completo", () => {
    const data = rampa(20, 20, 100, 140);
    const antes = calcularNiveles(data);
    expect(antes.alto - antes.bajo).toBeLessThan(60);
    mejorarPixeles(data, 20, 20, 0); // sin enfoque: solo niveles
    const despues = calcularNiveles(data);
    expect(despues.bajo).toBeLessThanOrEqual(5);
    expect(despues.alto).toBeGreaterThanOrEqual(250);
  });

  it("no toca el canal alfa", () => {
    const data = rampa(10, 10, 90, 160);
    mejorarPixeles(data, 10, 10);
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(255);
  });

  it("no amplifica una imagen casi plana (rango < 24)", () => {
    const data = rampa(10, 10, 120, 130);
    const copia = new Uint8ClampedArray(data);
    mejorarPixeles(data, 10, 10, 0);
    expect(Array.from(data)).toEqual(Array.from(copia));
  });

  it("el enfoque no altera zonas planas ni un borde ya en los extremos", () => {
    // 6x6: mitad izquierda negra, mitad derecha blanca (ya ocupa 0-255 → sin estirado de niveles)
    const ancho = 6, alto = 6;
    const data = new Uint8ClampedArray(ancho * alto * 4);
    for (let y = 0; y < alto; y++) {
      for (let x = 0; x < ancho; x++) {
        const v = x < 3 ? 0 : 255;
        data.set([v, v, v, 255], (y * ancho + x) * 4);
      }
    }
    mejorarPixeles(data, ancho, alto, 1);
    const px = (x: number, y: number) => data[(y * ancho + x) * 4]!;
    expect(px(1, 2)).toBe(0);
    expect(px(4, 2)).toBe(255);
    expect(px(2, 2)).toBe(0);
    expect(px(3, 2)).toBe(255);
  });

  it("el enfoque realza un borde de grises medios", () => {
    // Las filas de los bordes (0 y 5) ya usan 0 y 255, así que no hay estirado de niveles y se aprecia el enfoque.
    const ancho = 6, alto = 6;
    const data = new Uint8ClampedArray(ancho * alto * 4);
    for (let y = 0; y < alto; y++) {
      for (let x = 0; x < ancho; x++) {
        const extremo = y === 0 || y === alto - 1;
        const v = extremo ? (x < 3 ? 0 : 255) : x < 3 ? 80 : 180;
        data.set([v, v, v, 255], (y * ancho + x) * 4);
      }
    }
    mejorarPixeles(data, ancho, alto, 1);
    const px = (x: number, y: number) => data[(y * ancho + x) * 4]!;
    expect(px(2, 2)).toBeLessThan(px(1, 2)); // el lado oscuro del borde se oscurece más
    expect(px(3, 2)).toBeGreaterThan(px(4, 2)); // y el claro se aclara más
  });

  it("niveles de una imagen vacía", () => {
    expect(calcularNiveles(new Uint8ClampedArray(0))).toEqual({ bajo: 0, alto: 255 });
  });
});
