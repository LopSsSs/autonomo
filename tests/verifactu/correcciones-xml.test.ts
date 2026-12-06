// Pruebas de las correcciones de VERI*FACTU: duplicado Anulada, emparejamiento sin colisiones,
// rechazo local ante ErrorValidacionXml y resolución de IDOtro (EL/XI y validación NIF-IVA).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cifrarMaterial } from "@/lib/verifactu/cert";
import { procesarLote, type Lote, type Rpc } from "@/lib/verifactu/procesar";
import { estadoInterno, leerRespuesta } from "@/lib/verifactu/respuesta";
import type { Transporte } from "@/lib/verifactu/soap";
import {
  ErrorValidacionXml,
  esNifIvaComunitario,
  normalizarCodigoPais,
  resolverIdOtro,
  sobreSoap,
  xmlRegFactu,
  xmlRegistro,
} from "@/lib/verifactu/xml";
import { OBLIGADO_PRUEBA, SISTEMA_PRUEBA, altaPrueba, respuestaSimulada } from "./fixtures";

const CLAVE = randomBytes(32);
const ENV = { VERIFACTU_PRODUCTOR_NIF: "89890001K", VERIFACTU_PRODUCTOR_NOMBRE: "Productor de prueba" };

const DIR = path.resolve(__dirname);
const tmp = mkdtempSync(path.join(tmpdir(), "vf-corr-"));
let hayUv = true;
try {
  execFileSync("uv", ["--version"], { stdio: "ignore" });
} catch {
  hayUv = false;
}

function validarXsd(esquema: string, xml: string): string {
  const f = path.join(tmp, `c${Math.random().toString(36).slice(2)}.xml`);
  writeFileSync(f, xml, "utf8");
  try {
    return execFileSync("uv", ["run", "-q", "--with", "lxml", "python", "-I", path.join(DIR, "validar_xsd.py"), esquema, f], {
      encoding: "utf8",
      timeout: 120_000,
    }).trim();
  } catch (e) {
    return String((e as { stdout?: string }).stdout ?? e);
  }
}

type Res = Record<string, unknown> & {
  lineas?: { registro_id: string; estado: string; codigo: string | null; descripcion: string | null }[];
};

function rpcEspia() {
  const llamadas: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc: Rpc = async (fn, args) => {
    llamadas.push({ fn, args });
    return { data: null, error: null };
  };
  const resultado = () => llamadas.find((x) => x.fn === "vf_lote_resultado")?.args.p as Res;
  return { rpc, llamadas, resultado };
}

function crearLote(registros: Lote["registros"]): Lote {
  return {
    empresa_id: "e1",
    entorno: "pruebas",
    empresa: { nif: "89890001K", nombre: "Certificado Uno Telematicas", numero_instalacion: "AUT-1" },
    certificado: { cifrado: cifrarMaterial({ key: "k", cert: "c", ca: [] }, CLAVE), titular_nif: "89890001K" },
    registros,
  };
}

const NS_R = "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/RespuestaSuministro.xsd";
const NS_I = "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd";

function respuestaConFechas(
  estadoEnvio: string,
  lineas: { num: string; fecha: string; op?: "Alta" | "Anulacion"; estado: "Correcto" | "AceptadoConErrores" | "Incorrecto"; codigo?: string; desc?: string }[],
): string {
  const l = lineas
    .map(
      (x) =>
        `<tikR:RespuestaLinea><tikR:IDFactura><tik:IDEmisorFactura>89890001K</tik:IDEmisorFactura><tik:NumSerieFactura>${x.num}</tik:NumSerieFactura>` +
        `<tik:FechaExpedicionFactura>${x.fecha}</tik:FechaExpedicionFactura></tikR:IDFactura>` +
        `<tikR:Operacion><tik:TipoOperacion>${x.op ?? "Alta"}</tik:TipoOperacion></tikR:Operacion>` +
        `<tikR:EstadoRegistro>${x.estado}</tikR:EstadoRegistro>` +
        (x.codigo ? `<tikR:CodigoErrorRegistro>${x.codigo}</tikR:CodigoErrorRegistro>` : "") +
        (x.desc ? `<tikR:DescripcionErrorRegistro>${x.desc}</tikR:DescripcionErrorRegistro>` : "") +
        `</tikR:RespuestaLinea>`,
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Header/><env:Body>` +
    `<tikR:RespuestaRegFactuSistemaFacturacion xmlns:tikR="${NS_R}" xmlns:tik="${NS_I}">` +
    `<tikR:CSV>CSV-TEST</tikR:CSV>` +
    `<tikR:Cabecera><tik:ObligadoEmision><tik:NombreRazon>Certificado Uno Telematicas</tik:NombreRazon><tik:NIF>89890001K</tik:NIF></tik:ObligadoEmision></tikR:Cabecera>` +
    `<tikR:TiempoEsperaEnvio>60</tikR:TiempoEsperaEnvio><tikR:EstadoEnvio>${estadoEnvio}</tikR:EstadoEnvio>${l}` +
    `</tikR:RespuestaRegFactuSistemaFacturacion></env:Body></env:Envelope>`
  );
}

describe("1) respuesta.ts — EstadoRegistroDuplicado", () => {
  it("Correcta -> aceptado; AceptadaConErrores -> aceptado_con_errores; Anulada -> rechazado con mensaje claro", () => {
    const rOk = leerRespuesta(
      respuestaSimulada("Incorrecto", [{ num: "F-1", estado: "Incorrecto", codigo: "3000", desc: "Duplicado", duplicado: "Correcta" }]),
    );
    if (rOk.tipo !== "respuesta") throw new Error("respuesta esperada");
    expect(estadoInterno(rOk.lineas[0])).toMatchObject({ estado: "aceptado", codigo: null });

    const rErr = leerRespuesta(
      respuestaSimulada("Incorrecto", [{ num: "F-1", estado: "Incorrecto", codigo: "3000", desc: "Duplicado", duplicado: "AceptadaConErrores" }]),
    );
    if (rErr.tipo !== "respuesta") throw new Error("respuesta esperada");
    expect(estadoInterno(rErr.lineas[0])).toMatchObject({ estado: "aceptado_con_errores", codigo: "3000" });

    const rAnul = leerRespuesta(
      respuestaSimulada("Incorrecto", [{ num: "F-1", estado: "Incorrecto", codigo: "3000", desc: "Duplicado", duplicado: "Anulada" }]),
    );
    if (rAnul.tipo !== "respuesta") throw new Error("respuesta esperada");
    const estAnul = estadoInterno(rAnul.lineas[0]);
    expect(estAnul.estado).toBe("rechazado");
    expect(estAnul.codigo).toBe("3000");
    expect(estAnul.descripcion).toMatch(/anulado/i);
    expect(estAnul.descripcion).toContain("202612041000001");
  });

  it("un EstadoRegistroDuplicado desconocido no se marca nunca como aceptado", () => {
    const est = estadoInterno({
      numSerie: "F-1",
      fecha: "04-12-2026",
      operacion: "Alta",
      estado: "Incorrecto",
      codigo: "3000",
      descripcion: "Duplicado",
      duplicado: { idPeticion: "P1", estado: "Desconocido", codigo: "3000", descripcion: null },
    });
    expect(est.estado).toBe("rechazado");
    expect(est.codigo).toBe("3000");
  });
});

describe("2) procesar.ts — emparejamiento respuesta <-> registro sin colisiones", () => {
  it("distingue dos registros del mismo lote con igual operación y número pero distinta fecha", async () => {
    const r1 = altaPrueba({ num: "F-0001" });
    r1.registro.id = "00000000-0000-0000-0000-000000000011";
    r1.registro.fecha_expedicion = "01-01-2025";

    const r2 = altaPrueba({ num: "F-0001", prev: r1.registro.huella });
    r2.registro.id = "00000000-0000-0000-0000-000000000012";
    r2.registro.fecha_expedicion = "01-01-2026";

    const { rpc, resultado } = rpcEspia();
    // La AEAT responde en orden inverso para comprobar que se usa la fecha y no solo posición
    const xmlResp = respuestaConFechas("ParcialmenteCorrecto", [
      { num: "F-0001", fecha: "01-01-2026", estado: "Incorrecto", codigo: "1100", desc: "Fallo 2026" },
      { num: "F-0001", fecha: "01-01-2025", estado: "Correcto" },
    ]);
    const res = await procesarLote(crearLote([r1, r2]), {
      rpc,
      token: "t",
      claveCert: CLAVE,
      env: ENV,
      transporte: async () => ({ status: 200, cuerpo: xmlResp, ms: 5 }),
    });

    expect(res).toMatchObject({ resultado: "respuesta", aceptados: 1, rechazados: 1 });
    const lineas = resultado().lineas!;
    expect(lineas).toHaveLength(2);
    expect(lineas.find((l) => l.registro_id === r1.registro.id)?.estado).toBe("aceptado");
    expect(lineas.find((l) => l.registro_id === r2.registro.id)).toMatchObject({ estado: "rechazado", codigo: "1100" });
  });

  it("usa cola FIFO cuando dos registros del lote comparten operación, número y fecha", async () => {
    const r1 = altaPrueba({ num: "F-0001" });
    r1.registro.id = "00000000-0000-0000-0000-000000000021";
    const r2 = altaPrueba({ num: "F-0001", prev: r1.registro.huella });
    r2.registro.id = "00000000-0000-0000-0000-000000000022";
    r2.registro.subsanacion = "S";

    const { rpc, resultado } = rpcEspia();
    const xmlResp = respuestaConFechas("ParcialmenteCorrecto", [
      { num: "F-0001", fecha: "04-12-2026", estado: "Incorrecto", codigo: "1200", desc: "Primero rechazado" },
      { num: "F-0001", fecha: "04-12-2026", estado: "Correcto" },
    ]);
    const res = await procesarLote(crearLote([r1, r2]), {
      rpc,
      token: "t",
      claveCert: CLAVE,
      env: ENV,
      transporte: async () => ({ status: 200, cuerpo: xmlResp, ms: 5 }),
    });

    expect(res).toMatchObject({ resultado: "respuesta", aceptados: 1, rechazados: 1 });
    expect(resultado().lineas).toEqual([
      { registro_id: r1.registro.id, estado: "rechazado", codigo: "1200", descripcion: "Primero rechazado" },
      { registro_id: r2.registro.id, estado: "aceptado", codigo: null, descripcion: null },
    ]);
  });
});

describe("3) procesar.ts — ErrorValidacionXml local sin bloquear la cadena", () => {
  it("marca solo el registro inválido como rechazado (sin enviar SOAP ni contaminar con CSV) y deja volver a pendiente los válidos", async () => {
    const bueno = altaPrueba({ num: "F-2026-0001" });
    bueno.registro.id = "00000000-0000-0000-0000-000000000031";
    const malo = altaPrueba({ num: "F-2026-0002", prev: bueno.registro.huella });
    malo.registro.id = "00000000-0000-0000-0000-000000000032";
    malo.documento.receptor_nif = "123"; // NIF español inválido -> ErrorValidacionXml

    let enviado = false;
    const transporte: Transporte = async () => {
      enviado = true;
      return { status: 200, cuerpo: "", ms: 1 };
    };
    const { rpc, resultado } = rpcEspia();

    const res = await procesarLote(crearLote([bueno, malo]), {
      rpc,
      token: "t",
      claveCert: CLAVE,
      env: ENV,
      transporte,
    });

    expect(enviado).toBe(false);
    expect(res).toMatchObject({ resultado: "error", rechazados: 1 });
    expect(res.error).toMatch(/NIF del destinatario/);

    const p = resultado();
    expect(p.http_status).toBeUndefined();
    expect(p.csv).toBeUndefined();
    expect(p.lineas).toEqual([
      {
        registro_id: malo.registro.id,
        estado: "rechazado",
        codigo: "VALIDACION_XML",
        descripcion: expect.stringMatching(/NIF del destinatario/),
      },
    ]);
    // El registro válido NO está en lineas -> vf_lote_resultado lo devuelve a «pendiente» para el siguiente ciclo.
    expect(p.lineas!.some((l) => l.registro_id === bueno.registro.id)).toBe(false);
  });

  it("un NIF de productor mal configurado en pruebas no marca registros válidos como rechazados", async () => {
    const bueno = altaPrueba();
    const { rpc, resultado } = rpcEspia();
    const res = await procesarLote(crearLote([bueno]), {
      rpc,
      token: "t",
      claveCert: CLAVE,
      env: { VERIFACTU_PRODUCTOR_NIF: "123", VERIFACTU_PRODUCTOR_NOMBRE: "Productor" },
      transporte: async () => ({ status: 200, cuerpo: "", ms: 1 }),
    });
    expect(res.resultado).toBe("error");
    expect(resultado().lineas).toBeUndefined();
  });
});

describe("4) xml.ts — IDOtro (Grecia EL, Irlanda del Norte XI e IDType 02 vs 04)", () => {
  it("normaliza prefijos EL -> GR y XI -> GB y decide IDType 02 solo con NIF-IVA comunitario válido", () => {
    expect(normalizarCodigoPais("EL")).toBe("GR");
    expect(normalizarCodigoPais("XI")).toBe("GB");
    expect(normalizarCodigoPais("fr")).toBe("FR");

    // Grecia: CodigoPais ISO GR, prefijo NIF-IVA EL
    expect(resolverIdOtro("GR", "EL123456789")).toEqual({ codigoPais: "GR", idType: "02", id: "EL123456789" });
    expect(resolverIdOtro("EL", "EL 123456789")).toEqual({ codigoPais: "GR", idType: "02", id: "EL123456789" });
    expect(resolverIdOtro("GR", "GR123456789")).toEqual({ codigoPais: "GR", idType: "04", id: "GR123456789" });
    expect(resolverIdOtro("GR", "123456789")).toEqual({ codigoPais: "GR", idType: "04", id: "123456789" });

    // Irlanda del Norte: CodigoPais ISO GB, prefijo NIF-IVA XI
    expect(resolverIdOtro("GB", "XI123456789")).toEqual({ codigoPais: "GB", idType: "02", id: "XI123456789" });
    expect(resolverIdOtro("XI", "XI123456789012")).toEqual({ codigoPais: "GB", idType: "02", id: "XI123456789012" });
    expect(resolverIdOtro("GB", "XIGD123")).toEqual({ codigoPais: "GB", idType: "02", id: "XIGD123" });
    // Gran Bretaña post-Brexit (sin XI) -> IDType 04
    expect(resolverIdOtro("GB", "GB123456789")).toEqual({ codigoPais: "GB", idType: "04", id: "GB123456789" });

    // Otros países UE: IDType 02 solo si tiene prefijo y formato NIF-IVA válido del país
    expect(esNifIvaComunitario("DE", "DE123456789")).toBe(true);
    expect(esNifIvaComunitario("FR", "FR12345678901")).toBe(true);
    expect(esNifIvaComunitario("NL", "NL123456789B01")).toBe(true);
    expect(esNifIvaComunitario("AT", "ATU12345678")).toBe(true);
    expect(resolverIdOtro("FR", "12345678901")).toEqual({ codigoPais: "FR", idType: "04", id: "12345678901" });
    expect(resolverIdOtro("PT", "123456789")).toEqual({ codigoPais: "PT", idType: "04", id: "123456789" });
    expect(resolverIdOtro("DE", "FR12345678901")).toEqual({ codigoPais: "DE", idType: "04", id: "FR12345678901" });

    // Terceros países -> IDType 04
    expect(resolverIdOtro("US", "99-1234567")).toEqual({ codigoPais: "US", idType: "04", id: "991234567" });
  });

  it("rechaza un código de país que no sea ISO-2", () => {
    const el = altaPrueba();
    el.documento.pais_receptor = "ESP";
    el.documento.receptor_nif = "123456789";
    expect(() => xmlRegistro(el, SISTEMA_PRUEBA)).toThrow(ErrorValidacionXml);
  });

  it.skipIf(!hayUv)("genera XML válido contra SuministroLR.xsd para Grecia (EL), Irlanda del Norte (XI) y UE sin NIF-IVA (IDType 04)", () => {
    const griego = altaPrueba({ num: "F-GR-1" });
    griego.documento.pais_receptor = "EL";
    griego.documento.receptor_nif = "EL123456789";
    const xmlGr = xmlRegistro(griego, SISTEMA_PRUEBA);
    expect(xmlGr).toContain("<sf:IDOtro><sf:CodigoPais>GR</sf:CodigoPais><sf:IDType>02</sf:IDType><sf:ID>EL123456789</sf:ID></sf:IDOtro>");

    const norirlandes = altaPrueba({ num: "F-XI-1", prev: griego.registro.huella });
    norirlandes.documento.pais_receptor = "XI";
    norirlandes.documento.receptor_nif = "XI123456789";
    const xmlXi = xmlRegistro(norirlandes, SISTEMA_PRUEBA);
    expect(xmlXi).toContain("<sf:IDOtro><sf:CodigoPais>GB</sf:CodigoPais><sf:IDType>02</sf:IDType><sf:ID>XI123456789</sf:ID></sf:IDOtro>");

    const francesSinPrefijo = altaPrueba({ num: "F-FR-1", prev: norirlandes.registro.huella });
    francesSinPrefijo.documento.pais_receptor = "FR";
    francesSinPrefijo.documento.receptor_nif = "987654321";
    const xmlFr = xmlRegistro(francesSinPrefijo, SISTEMA_PRUEBA);
    expect(xmlFr).toContain("<sf:IDOtro><sf:CodigoPais>FR</sf:CodigoPais><sf:IDType>04</sf:IDType><sf:ID>987654321</sf:ID></sf:IDOtro>");

    const sobre = sobreSoap(xmlRegFactu(OBLIGADO_PRUEBA, [xmlGr, xmlXi, xmlFr]));
    expect(validarXsd("SuministroLR.xsd", sobre)).toBe("OK");
  }, 120_000);
});
