import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { DocumentoObra } from "@/features/piscinas/pdf-obra";
import { crearDatosDemo } from "@/lib/demo/datos";
import type { Equipo, Obra, Parte, Paso } from "@/lib/piscinas/tipos";

describe("PDF de la ficha", () => {
  it("se genera con los datos de ejemplo", async () => {
    const d = crearDatosDemo();
    const buf = await renderToBuffer(
      React.createElement(DocumentoObra, {
        obra: d.piscina_obras![0] as unknown as Obra, equipos: d.piscina_equipos as unknown as Equipo[],
        pasos: d.piscina_pasos as unknown as Paso[], partes: d.piscina_partes as unknown as Parte[], averias: [], fotos: [],
      }) as Parameters<typeof renderToBuffer>[0],
    );
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });
});
