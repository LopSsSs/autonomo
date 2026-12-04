// Remisión a la AEAT: certificado cifrado, lectura de respuestas y cola (con transporte simulado SOLO en «pruebas»).
import { randomBytes } from "node:crypto";
import forge from "node-forge";
import { describe, expect, it } from "vitest";
import { cifrarMaterial, descifrarMaterial, ErrorCertificado, leerP12 } from "@/lib/verifactu/cert";
import { procesarCola, procesarLote, type Lote, type Rpc } from "@/lib/verifactu/procesar";
import { estadoInterno, leerRespuesta } from "@/lib/verifactu/respuesta";
import { ErrorTransporte, type Transporte } from "@/lib/verifactu/soap";
import { FAULT_SIMULADO, altaPrueba, anulacionPrueba, respuestaSimulada } from "./fixtures";

const CLAVE = randomBytes(32);
const ENV = { VERIFACTU_PRODUCTOR_NIF: "89890001K", VERIFACTU_PRODUCTOR_NOMBRE: "Productor de prueba" };

/** Certificado autofirmado de prueba en .p12 (3DES, como los antiguos de la FNMT). */
function p12Prueba(password: string, caducado = false): Buffer {
  const k = forge.pki.rsa.generateKeyPair(1024);
  const c = forge.pki.createCertificate();
  c.publicKey = k.publicKey;
  c.serialNumber = "0a1b2c";
  c.validity.notBefore = new Date(Date.now() - 86_400_000 * (caducado ? 400 : 1));
  c.validity.notAfter = new Date(Date.now() + 86_400_000 * (caducado ? -1 : 365));
  c.setSubject([{ name: "commonName", value: "PRUEBA ESPANOL - 99999999R" }, { type: "2.5.4.5", value: "IDCES-99999999R" }]);
  c.setIssuer([{ name: "commonName", value: "CA de prueba" }]);
  c.sign(k.privateKey, forge.md.sha256.create());
  const asn = forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], password, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(asn).getBytes(), "binary");
}

describe("certificado electrónico", () => {
  it("lee un .p12, obtiene el NIF del titular y no guarda la contraseña", () => {
    const { material, info } = leerP12(p12Prueba("secreta"), "secreta");
    expect(info.titularNif).toBe("99999999R");
    expect(material.key).toContain("PRIVATE KEY");
    const cifrado = cifrarMaterial(material, CLAVE);
    expect(cifrado.startsWith("v1:")).toBe(true);
    expect(cifrado).not.toContain("PRIVATE");
    expect(cifrado).not.toContain("secreta");
    expect(descifrarMaterial(cifrado, CLAVE)).toEqual(material);
  });
  it("rechaza contraseña incorrecta y certificado caducado", () => {
    expect(() => leerP12(p12Prueba("a"), "b")).toThrow(ErrorCertificado);
    expect(() => leerP12(p12Prueba("a", true), "a")).toThrow(/caduc/);
  });
  it("detecta un cifrado manipulado o una clave distinta", () => {
    const c = cifrarMaterial({ key: "k", cert: "c", ca: [] }, CLAVE);
    const b = Buffer.from(c.slice(3), "base64");
    b[b.length - 1] ^= 1;
    expect(() => descifrarMaterial("v1:" + b.toString("base64"), CLAVE)).toThrow(ErrorCertificado);
    expect(() => descifrarMaterial(c, randomBytes(32))).toThrow(ErrorCertificado);
  });
});

describe("respuesta de la AEAT", () => {
  it("lee CSV, tiempo de espera, estado y líneas", () => {
    const r = leerRespuesta(
      respuestaSimulada(
        "ParcialmenteCorrecto",
        [
          { num: "F-1", estado: "Correcto" },
          { num: "F-2", estado: "Incorrecto", codigo: "1100", desc: "Valor &amp; erróneo" },
        ],
        { csv: "CSV123", espera: 90 },
      ),
    );
    if (r.tipo !== "respuesta") throw new Error("tipo " + r.tipo);
    expect(r.csv).toBe("CSV123");
    expect(r.tiempoEspera).toBe(90);
    expect(r.estadoEnvio).toBe("ParcialmenteCorrecto");
    expect(r.lineas[1]).toMatchObject({ numSerie: "F-2", estado: "Incorrecto", codigo: "1100", descripcion: "Valor & erróneo" });
  });
  it("un duplicado toma el estado que ya consta en la AEAT", () => {
    const r = leerRespuesta(
      respuestaSimulada("Incorrecto", [{ num: "F-1", estado: "Incorrecto", codigo: "3000", desc: "Registro de facturación duplicado.", duplicado: "Correcta" }]),
    );
    if (r.tipo !== "respuesta") throw new Error("tipo");
    expect(estadoInterno(r.lineas[0]).estado).toBe("aceptado");
    const r2 = leerRespuesta(respuestaSimulada("Incorrecto", [{ num: "F-1", estado: "Incorrecto", codigo: "3000", duplicado: "AceptadaConErrores" }]));
    if (r2.tipo !== "respuesta") throw new Error("tipo");
    expect(estadoInterno(r2.lineas[0]).estado).toBe("aceptado_con_errores");
  });
  it("reconoce un SOAP Fault", () => {
    expect(leerRespuesta(FAULT_SIMULADO)).toMatchObject({ tipo: "fault", mensaje: expect.stringContaining("4102") });
  });
});

/* ─────────────── Cola: rpc simulado que guarda las llamadas ─────────────── */
type Res = Record<string, unknown> & { lineas?: { estado: string }[] };
function preparar(l: Lote) {
  const llamadas: { fn: string; args: Record<string, unknown> }[] = [];
  let entregado = false;
  const rpc: Rpc = async (fn, args) => {
    llamadas.push({ fn, args });
    if (fn === "vf_lote_tomar") {
      if (entregado) return { data: null, error: null };
      entregado = true;
      return { data: l, error: null };
    }
    return { data: null, error: null };
  };
  const resultado = () => llamadas.find((x) => x.fn === "vf_lote_resultado")?.args.p as Res;
  return { rpc, llamadas, resultado };
}
function lote(entorno: "pruebas" | "produccion" = "pruebas", registros = [altaPrueba()]): Lote {
  return {
    empresa_id: "e1",
    entorno,
    empresa: { nif: "89890001K", nombre: "Certificado Uno Telematicas", numero_instalacion: "AUT-1" },
    certificado: { cifrado: cifrarMaterial({ key: "k", cert: "c", ca: [] }, CLAVE), titular_nif: "89890001K" },
    registros,
  };
}
const responde =
  (xml: string, status = 200): Transporte =>
  async () => ({ status, cuerpo: xml, ms: 5 });

describe("cola de remisión (entorno de pruebas, respuestas simuladas)", () => {
  it("respuesta aceptada: registra CSV, tiempo de espera y XML fijado", async () => {
    const { rpc, resultado } = preparar(lote());
    const r = await procesarCola({
      rpc, token: "t", claveCert: CLAVE, env: ENV,
      transporte: responde(respuestaSimulada("Correcto", [{ num: "F-2026-0001", estado: "Correcto" }], { csv: "CSV9" })),
    });
    expect(r[0]).toMatchObject({ resultado: "respuesta", aceptados: 1 });
    const p = resultado();
    expect(p).toMatchObject({ http_status: 200, csv: "CSV9", tiempo_espera: 60, estado_envio: "Correcto" });
    expect(p.lineas).toEqual([{ registro_id: expect.any(String), estado: "aceptado", codigo: null, descripcion: null }]);
    expect(String(p.peticion_xml)).toContain("<sf:RegistroAlta>");
    expect((p.xmls as unknown[]).length).toBe(1);
  });
  it("aceptada con errores y rechazada se distinguen por registro", async () => {
    const h = altaPrueba().registro.huella;
    const { rpc, resultado } = preparar(lote("pruebas", [altaPrueba(), altaPrueba({ num: "F-2026-0002", prev: h })]));
    await procesarCola({
      rpc, token: "t", claveCert: CLAVE, env: ENV,
      transporte: responde(
        respuestaSimulada("ParcialmenteCorrecto", [
          { num: "F-2026-0001", estado: "AceptadoConErrores", codigo: "2000", desc: "Aviso" },
          { num: "F-2026-0002", estado: "Incorrecto", codigo: "1100", desc: "Error" },
        ]),
      ),
    });
    expect(resultado().lineas!.map((x) => x.estado)).toEqual(["aceptado_con_errores", "rechazado"]);
  });
  it("pérdida de conexión: ningún estado nuevo, queda para reintento (sin http_status)", async () => {
    const { rpc, resultado } = preparar(lote());
    const caida: Transporte = async () => {
      throw new ErrorTransporte("ECONNRESET", 30);
    };
    const r = await procesarCola({ rpc, token: "t", transporte: caida, claveCert: CLAVE, env: ENV });
    expect(r[0].error).toMatch(/Sin conexión con la AEAT/);
    const p = resultado();
    expect(p.http_status).toBeUndefined();
    expect(p.lineas).toBeUndefined();
    expect((p.xmls as unknown[]).length).toBe(1); // el XML se fija para reenviarlo idéntico
  });
  it("SOAP Fault: se guarda la respuesta y el registro vuelve a la cola", async () => {
    const { rpc, resultado } = preparar(lote());
    const r = await procesarCola({ rpc, token: "t", transporte: responde(FAULT_SIMULADO, 500), claveCert: CLAVE, env: ENV });
    expect(r[0].error).toContain("4102");
    expect(resultado()).toMatchObject({ http_status: 500 });
    expect(resultado().lineas).toBeUndefined();
  });
  it("reintento tras reinicio: reutiliza el XML ya fijado (envío idéntico)", async () => {
    const el = altaPrueba();
    el.registro.xml = "<sf:RegistroAlta>FIJADO</sf:RegistroAlta>";
    const { rpc, resultado } = preparar(lote("pruebas", [el]));
    await procesarCola({
      rpc, token: "t", claveCert: CLAVE, env: ENV,
      transporte: responde(respuestaSimulada("Correcto", [{ num: "F-2026-0001", estado: "Correcto" }])),
    });
    expect(String(resultado().peticion_xml)).toContain("FIJADO");
  });
  it("anulación: la línea «Anulacion» se asigna al registro de anulación", async () => {
    const { rpc, resultado } = preparar(lote("pruebas", [anulacionPrueba(altaPrueba().registro.huella)]));
    await procesarCola({
      rpc, token: "t", claveCert: CLAVE, env: ENV,
      transporte: responde(respuestaSimulada("Correcto", [{ num: "F-2026-0001", op: "Anulacion", estado: "Correcto" }])),
    });
    expect(resultado().lineas![0].estado).toBe("aceptado");
  });
  it("sin productor configurado no se envía nada", async () => {
    const { rpc, resultado } = preparar(lote());
    let enviado = false;
    const t: Transporte = async () => {
      enviado = true;
      return { status: 200, cuerpo: "", ms: 1 };
    };
    const r = await procesarCola({ rpc, token: "t", transporte: t, claveCert: CLAVE, env: {} });
    expect(enviado).toBe(false);
    expect(r[0].error).toMatch(/productor/);
    expect(resultado().http_status).toBeUndefined();
  });
  it("en producción nunca se acepta un transporte simulado", async () => {
    const { rpc } = preparar(lote("produccion"));
    await expect(procesarLote(lote("produccion"), { rpc, token: "t", transporte: responde(""), claveCert: CLAVE, env: ENV })).rejects.toThrow(/producción/);
  });
});
