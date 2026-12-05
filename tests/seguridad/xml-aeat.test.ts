import { describe, expect, it } from "vitest";
import { leerRespuesta, valor } from "@/lib/verifactu/respuesta";
import { esc } from "@/lib/verifactu/xml";

describe("XML de la AEAT: XXE y escapado", () => {
  it("una respuesta con DTD/entidades se rechaza sin procesarla", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><RespuestaRegFactuSistemaFacturacion>&x;</RespuestaRegFactuSistemaFacturacion>`;
    expect(leerRespuesta(xxe)).toEqual({ tipo: "desconocida", mensaje: "Respuesta con DTD rechazada" });
  });
  it("una referencia numérica fuera de rango no tumba el lector", () => {
    expect(valor("<a>x&#99999999;y&#xD800;z</a>", "a")).toBe("x�y�z");
  });
  it("la salida escapa los cinco caracteres especiales", () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;");
  });
});
