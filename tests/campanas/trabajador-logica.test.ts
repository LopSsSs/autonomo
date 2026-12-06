import { describe, it, expect } from "vitest";
import {
  clasificarErrorSmtp, ultimaBarrera, enmascarar, codigoDeRespuesta, esRebote, bajaExplicita, decidirBaja, asuntoRespuesta, anonimizar, elegirEjemplos,
} from "../../worker/campanas/logica";

const PIE = "\n\nSi no desea recibir más correos, responda indicando BAJA.";

describe("clasificarErrorSmtp", () => {
  it("5xx del destinatario → rebote y la campaña sigue", () => {
    const r = clasificarErrorSmtp({ code: "EENVELOPE", responseCode: 550, message: "User unknown" });
    expect(r).toMatchObject({ estado: "rebote", pausar: null, codigo: "550" });
  });
  it("4xx del destinatario → error y la campaña sigue", () => {
    expect(clasificarErrorSmtp({ code: "EENVELOPE", responseCode: 452, message: "Mailbox full" })).toMatchObject({ estado: "error", pausar: null });
  });
  it("fallo de cuenta o conexión → vuelve a la cola y pausa", () => {
    for (const e of [{ code: "EAUTH", responseCode: 535 }, { code: "ECONNECTION" }, { code: "ETIMEDOUT", command: "CONN" }]) {
      const r = clasificarErrorSmtp(e);
      expect(r.estado).toBe("pendiente");
      expect(r.pausar).toBeTruthy();
    }
  });
  it("corte a mitad → incierto y pausa (nunca se reenvía solo)", () => {
    const r = clasificarErrorSmtp({ code: "ETIMEDOUT", command: "DATA", message: "Timeout" });
    expect(r.estado).toBe("incierto");
    expect(r.pausar).toBeTruthy();
  });
  it("un error que no es objeto también se trata como incierto", () => {
    expect(clasificarErrorSmtp("boom").estado).toBe("incierto");
  });
});

describe("ultimaBarrera", () => {
  const ok = { email: "ana@ejemplo-uno.es", asunto: "Consulta", cuerpo: "Hola Ana." + PIE };
  it("deja pasar un envío correcto", () => expect(ultimaBarrera(ok)).toBeNull());
  it("bloquea destinatario no válido", () => expect(ultimaBarrera({ ...ok, email: "nada" })).toMatch(/Destinatario/));
  it("bloquea variables sin sustituir", () => expect(ultimaBarrera({ ...ok, cuerpo: "Hola {{Nombre}}" + PIE })).toMatch(/variables/));
  it("bloquea precios", () => expect(ultimaBarrera({ ...ok, asunto: "Oferta" })).toMatch(/Oferta/i));
  it("bloquea sin pie legal", () => expect(ultimaBarrera({ ...ok, cuerpo: "Hola" })).toMatch(/pie legal/));
});

describe("utilidades", () => {
  it("enmascarar no muestra el correo completo", () => expect(enmascarar("Laura@Ejemplo-Uno.es")).toBe("la***@ejemplo-uno.es"));
  it("codigoDeRespuesta", () => {
    expect(codigoDeRespuesta("250 2.0.0 OK")).toBe("250");
    expect(codigoDeRespuesta(undefined)).toBe("250");
  });
  it("esRebote", () => {
    expect(esRebote({ email: "mailer-daemon@x.es", asunto: "x" })).toBe(true);
    expect(esRebote({ email: "ana@x.es", asunto: "Undeliverable: Consulta" })).toBe(true);
    expect(esRebote({ email: "ana@x.es", asunto: "Re: Consulta" })).toBe(false);
  });
  it("anonimizar quita correos y teléfonos", () => {
    expect(anonimizar("Llama al 612 345 678 o escribe a pepe@x.es")).toBe("Llama al [teléfono] o escribe a [email]");
  });
  it("asuntoRespuesta", () => {
    expect(asuntoRespuesta("Consulta", () => true)).toBe("Re: Consulta");
    expect(asuntoRespuesta("RE: Consulta", () => true)).toBe("RE: Consulta");
    expect(asuntoRespuesta("Precio", () => false)).toBe("Re: tu consulta");
  });
});

describe("bajas", () => {
  it("«BAJA» explícita en el asunto o en la primera línea", () => {
    expect(bajaExplicita({ asunto: "RE: BAJA", propio: "" })).toBe(true);
    expect(bajaExplicita({ asunto: "Re: Consulta", propio: "Baja\nGracias" })).toBe(true);
    expect(bajaExplicita({ asunto: "Re: Consulta", propio: "Me interesa, pero no ahora" })).toBe(false);
  });
  it("explícita y verificada → se registra", () => {
    expect(decidirBaja({ asunto: "BAJA", propio: "", verificado: true }, null)).toEqual({ registrar: true, posible: true });
  });
  it("remitente no verificado → nunca se registra sola, la revisa una persona", () => {
    expect(decidirBaja({ asunto: "BAJA", propio: "", verificado: false }, null)).toEqual({ registrar: false, posible: true });
  });
  it("IA segura (≥ 0,7) registra; IA dudosa o detector local solo avisa", () => {
    const c = { asunto: "Re: x", propio: "no me escriban más", verificado: true };
    expect(decidirBaja(c, { esBaja: true, confianza: 0.9, fuente: "gemini" }).registrar).toBe(true);
    expect(decidirBaja(c, { esBaja: true, confianza: 0.5, fuente: "gemini" })).toEqual({ registrar: false, posible: true });
    expect(decidirBaja(c, { esBaja: true, confianza: 0.6, fuente: "local" })).toEqual({ registrar: false, posible: true });
    expect(decidirBaja(c, { esBaja: false, confianza: 0.9, fuente: "gemini" })).toEqual({ registrar: false, posible: false });
  });
});

describe("elegirEjemplos", () => {
  const ej = (cliente: string, i = 0) => ({ cliente, respuesta: `resp ${i}` });
  it("con pocos ejemplos los devuelve todos tal cual", () => {
    const lista = [ej("uno"), ej("dos")];
    expect(elegirEjemplos("lo que sea", lista)).toEqual(lista);
  });
  it("con cientos devuelve como mucho 10: los 3 últimos y los más parecidos", () => {
    const lista = Array.from({ length: 300 }, (_, i) => ej(`correo generico numero ${i} sin relacion alguna`, i));
    lista[200] = ej("necesitamos presupuesto del seguro decenal para una promocion de viviendas", 200);
    lista[250] = ej("quiero saber las condiciones del seguro decenal en obra nueva", 250);
    const r = elegirEjemplos("Buenas, nos interesa el seguro decenal de una promoción", lista);
    expect(r).toHaveLength(10);
    expect(r.slice(0, 3).map((x) => x.respuesta)).toEqual(["resp 0", "resp 1", "resp 2"]);
    const respuestas = r.map((x) => x.respuesta);
    expect(respuestas).toContain("resp 200");
    expect(respuestas).toContain("resp 250");
  });
  it("sin coincidencias rellena por recencia y no repite ejemplos", () => {
    const lista = Array.from({ length: 40 }, (_, i) => ej(`texto aleatorio ${i}`, i));
    const r = elegirEjemplos("zzzz qqqq", lista);
    expect(r.map((x) => x.respuesta)).toEqual(["resp 0", "resp 1", "resp 2", "resp 3", "resp 4", "resp 5", "resp 6", "resp 7", "resp 8", "resp 9"]);
    expect(new Set(r).size).toBe(10);
  });
});
