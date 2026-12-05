import { describe, it, expect } from "vitest";
import { detectarColumnas, construirContactos, leerCsv, letraColumna } from "@/lib/campanas/importar";

describe("detectarColumnas", () => {
  it("por cabecera", () => {
    const d = detectarColumnas([
      ["Email", "Nombre", "Empresa", "Teléfono"],
      ["ana@ejemplo-uno.es", "Ana", "Obras Sur SL", "612345678"],
    ]);
    expect(d.cabecera).toBe(true);
    expect(d.mapa).toMatchObject({ email: 0, nombre: 1, empresa: 2, telefono: 3 });
  });
  it("sin cabecera, por el contenido", () => {
    const d = detectarColumnas([
      ["612345678", "", "Laura", "laura@ejemplo-uno.es"],
      ["699111222", "", "Pedro", "pedro@ejemplo-dos.es"],
      ["655333444", "", "Marta", "marta@ejemplo-tres.es"],
    ]);
    expect(d.cabecera).toBe(false);
    expect(d.mapa).toMatchObject({ email: 3, telefono: 0, nombre: 2 });
  });
  it("una columna titulada «Nombre» llena de teléfonos no es el nombre", () => {
    const d = detectarColumnas([
      ["Email", "Nombre"],
      ["a@ejemplo-uno.es", "612345678"],
      ["b@ejemplo-uno.es", "699111222"],
    ]);
    expect(d.mapa.nombre).not.toBe(1);
    expect(d.mapa.telefono).toBe(1);
  });
});

describe("construirContactos", () => {
  const det = { cabecera: false, mapa: { email: 0, nombre: 1, empresa: 2, telefono: 3, telefono2: -1 } };
  it("separa inválidos, duplicados, bajas y ya enviados", () => {
    const r = construirContactos(
      [
        ["no-es-correo", "Ana", "", ""],
        ["ANA@Ejemplo-Uno.es", "Ana", "Obras Sur", ""],
        ["ana@ejemplo-uno.es", "Ana", "Obras Sur", ""],
        ["baja@ejemplo-uno.es", "B", "", ""],
        ["ya@ejemplo-uno.es", "Y", "", ""],
      ],
      det,
      { bajas: new Set(["baja@ejemplo-uno.es"]), yaEnviados: new Set(["ya@ejemplo-uno.es"]) },
    );
    expect(r.invalidos).toEqual([{ fila: 1, email: "no-es-correo" }]);
    expect(r.duplicados).toBe(1);
    expect(r.bajas).toBe(1);
    expect(r.yaEnviados).toBe(1);
    expect(r.validos.map((c) => c.email)).toEqual(["ana@ejemplo-uno.es"]);
  });
  it("un teléfono en Nombre pasa a Teléfono", () => {
    const [c] = construirContactos([["ana@ejemplo-uno.es", "612 345 678", "Obras Sur", ""]], det).validos;
    expect(c?.nombre).toBe("");
    expect(c?.telefono).toBe("612 345 678");
  });
  it("las filas vacías no cuentan como inválidas", () => {
    expect(construirContactos([["", "", "", ""]], det).invalidos).toEqual([]);
  });
});

describe("leerCsv", () => {
  it("con «;»", () => expect(leerCsv("a;b;c\n1;2;3")).toEqual([["a", "b", "c"], ["1", "2", "3"]]));
  it("con «,»", () => expect(leerCsv("a,b\r\n1,2")).toEqual([["a", "b"], ["1", "2"]]));
  it("comillas, separador dentro y comillas escapadas", () => {
    expect(leerCsv('"a; b";c\n"d""e";f')).toEqual([["a; b", "c"], ['d"e', "f"]]);
  });
  it("quita el BOM", () => expect(leerCsv("﻿a;b\n1;2")[0]).toEqual(["a", "b"]));
  it("salto de línea dentro de comillas", () => expect(leerCsv('"x\ny";z')).toEqual([["x\ny", "z"]]));
});

describe("letraColumna", () => {
  it.each([[0, "A"], [25, "Z"], [26, "AA"], [27, "AB"]] as const)("%i → %s", (i, l) => expect(letraColumna(i)).toBe(l));
});
