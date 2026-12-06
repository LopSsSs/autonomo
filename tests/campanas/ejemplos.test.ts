import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { anonimizarEjemplo, contieneImportes, huellaEjemplo } from "../../src/lib/campanas/ejemplos";

describe("anonimizarEjemplo", () => {
  it("quita correos y teléfonos", () => {
    expect(anonimizarEjemplo("Llama al 612 345 678 o escribe a pepe@x.es")).toBe("Llama al [teléfono] o escribe a [email]");
  });
  it("deja intacto el resto del texto", () => {
    expect(anonimizarEjemplo("Buenos días, te llamo mañana.")).toBe("Buenos días, te llamo mañana.");
  });
});

describe("contieneImportes", () => {
  it("detecta euros en cualquier forma", () => {
    expect(contieneImportes("son 1.200 €")).toBe(true);
    expect(contieneImportes("unos 350 euros")).toBe(true);
    expect(contieneImportes("500 EUR")).toBe(true);
  });
  it("no se dispara con texto normal ni con números sueltos", () => {
    expect(contieneImportes("Necesito el proyecto y el DO.1")).toBe(false);
    expect(contieneImportes("son 12 viviendas")).toBe(false);
  });
});

describe("huellaEjemplo", () => {
  it("coincide con sha256('cliente|respuesta') en hexadecimal, como la base de datos", async () => {
    const esperado = createHash("sha256").update("¿Cuánto tardáis?|Unos días, con tilde.", "utf8").digest("hex");
    expect(await huellaEjemplo("¿Cuánto tardáis?", "Unos días, con tilde.")).toBe(esperado);
  });
});
