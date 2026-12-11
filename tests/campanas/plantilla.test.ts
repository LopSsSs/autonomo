import { describe, it, expect } from "vitest";
import {
  renderizar, generoPorNombre, validarPlantilla, validarRespuesta, pausaAleatoriaMs, horaEnvioRespuesta, minutosMadrid,
  PAUSA_MIN_MS, PAUSA_MAX_MS, extraerCorreos,
} from "@/lib/campanas/plantilla";

const PIE = "\n\nSi no desea recibir más correos, responda indicando BAJA.";

describe("renderizar", () => {
  it("sustituye {{Nombre}}", () => {
    expect(renderizar({ asunto: "Hola {{Nombre}}", cuerpo: "x" + PIE }, { nombre: "Ana" }).asunto).toBe("Hola Ana");
  });
  it("concuerda «Estimado» con el género del nombre", () => {
    expect(renderizar({ asunto: "a", cuerpo: "Estimado {{Nombre}}" }, { nombre: "Ana" }).cuerpo).toBe("Estimada Ana");
    expect(renderizar({ asunto: "a", cuerpo: "Estimado {{Nombre}}" }, { nombre: "Juan" }).cuerpo).toBe("Estimado Juan");
  });
  it("sin nombre ni empresa usa «compañero»", () => {
    expect(renderizar({ asunto: "a", cuerpo: "Estimado {{Nombre}}" }, {}).cuerpo).toBe("Estimado compañero");
  });
  it("sin nombre y con empresa usa «equipo de …»", () => {
    expect(renderizar({ asunto: "a", cuerpo: "Estimado {{Nombre}}" }, { empresa: "Obras Sur" }).cuerpo).toBe("Estimado equipo de Obras Sur");
  });
  it("{{Empresa}} vacía pasa a «vuestra empresa»", () => {
    expect(renderizar({ asunto: "a", cuerpo: "Para {{Empresa}}" }, { empresa: "" }).cuerpo).toBe("Para vuestra empresa");
  });
  it("una variable desconocida impide el envío", () => {
    expect(() => renderizar({ asunto: "Hola {{Otra}}", cuerpo: "x" }, { nombre: "Ana" })).toThrow(/sin sustituir/);
  });
});

describe("generoPorNombre", () => {
  it.each([["María José", "f"], ["Carmen", "f"], ["Borja", "m"], ["Juan", "m"], ["", null]] as const)("%s → %s", (n, g) => {
    expect(generoPorNombre(n)).toBe(g);
  });
});

describe("validarPlantilla", () => {
  it("rechaza precios y palabras comerciales", () => {
    expect(validarPlantilla({ asunto: "a", cuerpo: "Son 10 €" + PIE })).toMatch(/«€»/);
    expect(validarPlantilla({ asunto: "Nuestro precio", cuerpo: "x" + PIE })).toMatch(/precio/i);
  });
  it("rechaza HTML", () => {
    expect(validarPlantilla({ asunto: "a", cuerpo: "<b>hola</b>" + PIE })).toMatch(/HTML/);
  });
  it("exige el pie legal", () => {
    expect(validarPlantilla({ asunto: "a", cuerpo: "Hola {{Nombre}}" })).toMatch(/pie legal/);
  });
  it("rechaza variables no soportadas", () => {
    expect(validarPlantilla({ asunto: "a", cuerpo: "{{Telefono}}" + PIE })).toMatch(/Variable no soportada/);
  });
  it("acepta una plantilla correcta", () => {
    expect(validarPlantilla({ asunto: "Consulta", cuerpo: "Hola {{Nombre}}, de {{Empresa}}." + PIE })).toBeNull();
  });
});

describe("validarRespuesta", () => {
  const opts = { cuentaPropia: "yo@decenal.es", dominioPropio: "decenal.es" };
  it("vacía", () => expect(validarRespuesta("", opts)).toEqual(["La respuesta está vacía."]));
  it("detecta precios", () => expect(validarRespuesta("Son 1.200 €", opts).length).toBeGreaterThan(0));
  it("detecta trucos con espacios («p r e c i o»)", () => expect(validarRespuesta("Le paso el p r e c i o mañana", opts).length).toBeGreaterThan(0));
  it("detecta otra dirección de correo", () => {
    expect(validarRespuesta("Escriba a otro@x.com", opts).some((p) => p.includes("otro@x.com"))).toBe(true);
  });
  it("admite la cuenta propia", () => expect(validarRespuesta("Escríbame a yo@decenal.es cuando quiera.", opts)).toEqual([]));
  it("detecta enlaces ajenos y admite la web propia", () => {
    expect(validarRespuesta("Mire otra.com", opts).some((p) => p.includes("enlace ajeno"))).toBe(true);
    expect(validarRespuesta("Mire www.decenal.es", opts)).toEqual([]);
  });
  it("un texto normal pasa", () => expect(validarRespuesta("Gracias por su respuesta. Le llamo mañana por la mañana.", opts)).toEqual([]));
});

describe("pausaAleatoriaMs", () => {
  it("entre 12 y 18 s", () => {
    expect(pausaAleatoriaMs(0)).toBe(PAUSA_MIN_MS);
    expect(pausaAleatoriaMs(0.9999999)).toBeLessThanOrEqual(PAUSA_MAX_MS);
  });
});

describe("horaEnvioRespuesta", () => {
  it("en horario: 2 minutos después con aleatorio 0", () => {
    const ahora = new Date("2026-12-07T10:00:00Z");
    expect(horaEnvioRespuesta(ahora, 0).getTime() - ahora.getTime()).toBe(120_000);
  });
  it("de noche se retrasa a la mañana (8:30-21:00 en Madrid)", () => {
    const ahora = new Date("2026-12-07T21:30:00Z");
    const r = horaEnvioRespuesta(ahora, 0.5);
    const m = minutosMadrid(r);
    expect(r.getTime()).toBeGreaterThan(ahora.getTime());
    expect(m).toBeGreaterThanOrEqual(8 * 60 + 30);
    expect(m).toBeLessThan(21 * 60);
  });
});

describe("extraerCorreos", () => {
  const texto = "Escribe directamente a nuestro equipo de Real Estate en realestate@reental.co [realestate@reental.co], que valora esto. Antes: inversores@reental.co.";
  it("encuentra las direcciones del mensaje sin repetirlas ni arrastrar puntuación", () => {
    expect(extraerCorreos(texto)).toEqual(["realestate@reental.co", "inversores@reental.co"]);
  });
  it("omite las direcciones excluidas (el propio remitente)", () => {
    expect(extraerCorreos(texto, ["Inversores@Reental.co"])).toEqual(["realestate@reental.co"]);
  });
  it("sin correos devuelve lista vacía", () => {
    expect(extraerCorreos("Gracias, hablamos")).toEqual([]);
    expect(extraerCorreos(null)).toEqual([]);
  });
});
