// Valida los XML generados contra los XSD oficiales de la AEAT (lxml vía uv). Se omite si uv no está instalado.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sobreSoap, xmlConsulta, xmlRegFactu, xmlRegistro, ErrorValidacionXml } from "@/lib/verifactu/xml";
import { OBLIGADO_PRUEBA, SISTEMA_PRUEBA, altaPrueba, anulacionPrueba, respuestaSimulada } from "./fixtures";

const DIR = path.resolve(__dirname);
const tmp = mkdtempSync(path.join(tmpdir(), "vf-xsd-"));
let hayUv = true;
try {
  execFileSync("uv", ["--version"], { stdio: "ignore" });
} catch {
  hayUv = false;
}

function validar(esquema: string, xml: string): string {
  const f = path.join(tmp, `x${Math.random().toString(36).slice(2)}.xml`);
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

describe.skipIf(!hayUv)("XML VERI*FACTU contra los XSD oficiales", () => {
  it("alta F1 (primer registro, varios tipos y exenta) es válida", () => {
    const x = sobreSoap(xmlRegFactu(OBLIGADO_PRUEBA, [xmlRegistro(altaPrueba(), SISTEMA_PRUEBA)]));
    expect(validar("SuministroLR.xsd", x)).toBe("OK");
  }, 120_000);

  it("lote con alta encadenada, rectificativa R1, destinatario extranjero y anulación es válido", () => {
    const h = altaPrueba().registro.huella;
    const regs = [
      xmlRegistro(altaPrueba({ num: "F-2026-0002", prev: h, extranjero: true }), SISTEMA_PRUEBA),
      xmlRegistro(altaPrueba({ num: "R-2026-0001", prev: h, rect: true }), SISTEMA_PRUEBA),
      xmlRegistro(anulacionPrueba(h), SISTEMA_PRUEBA),
    ];
    expect(validar("SuministroLR.xsd", sobreSoap(xmlRegFactu(OBLIGADO_PRUEBA, regs)))).toBe("OK");
  }, 120_000);

  it("subsanación tras rechazo (Subsanacion=S, RechazoPrevio=X) es válida", () => {
    const el = altaPrueba();
    el.registro.subsanacion = "S";
    el.registro.rechazo_previo = "X";
    const x = xmlRegFactu(OBLIGADO_PRUEBA, [xmlRegistro(el, SISTEMA_PRUEBA)]);
    expect(x.indexOf("<sf:Subsanacion>S</sf:Subsanacion><sf:RechazoPrevio>X</sf:RechazoPrevio><sf:TipoFactura>")).toBeGreaterThan(0);
    expect(validar("SuministroLR.xsd", x)).toBe("OK");
  }, 120_000);

  it("las respuestas simuladas de los tests siguen RespuestaSuministro.xsd", () => {
    const x = respuestaSimulada("ParcialmenteCorrecto", [
      { num: "F-1", estado: "Correcto" },
      { num: "F-2", estado: "Incorrecto", codigo: "3000", desc: "Duplicado", duplicado: "Correcta" },
    ], { csv: "A1B2" });
    expect(validar("RespuestaSuministro.xsd", x)).toBe("OK");
  }, 120_000);

  it("consulta (prueba de conexión) es válida", () => {
    expect(validar("ConsultaLR.xsd", sobreSoap(xmlConsulta(OBLIGADO_PRUEBA, 2026, 12)))).toBe("OK");
  }, 120_000);
});

describe("validación previa al envío", () => {
  it("rechaza un registro con NIF de destinatario inválido sin generar XML", () => {
    const el = altaPrueba();
    el.documento.receptor_nif = "123";
    expect(() => xmlRegistro(el, SISTEMA_PRUEBA)).toThrow(ErrorValidacionXml);
  });
  it("rechaza si falta el productor del sistema informático", () => {
    expect(() => xmlRegistro(altaPrueba(), { ...SISTEMA_PRUEBA, nif: "" })).toThrow(/productor/);
  });
  it("escapa caracteres especiales", () => {
    expect(xmlRegistro(altaPrueba(), SISTEMA_PRUEBA)).toContain("Cliente &amp; Hijos &lt;SL&gt;");
  });
});

describe.skipIf(!hayUv)("F2, R5 y rectificativa por sustitución contra el XSD oficial", () => {
  it("F2 simplificada sin Destinatarios es válida", () => {
    const el = altaPrueba({ num: "T-2026-0001" });
    el.registro.tipo_factura = "F2";
    el.documento.receptor_nif = null;
    el.documento.receptor_nombre = null;
    const reg = xmlRegistro(el, SISTEMA_PRUEBA);
    expect(reg).toContain("<sf:TipoFactura>F2</sf:TipoFactura>");
    expect(reg).not.toContain("Destinatarios");
    expect(validar("SuministroLR.xsd", sobreSoap(xmlRegFactu(OBLIGADO_PRUEBA, [reg])))).toBe("OK");
  }, 120_000);

  it("R1 por sustitución (S) lleva ImporteRectificacion y es válida", () => {
    const el = altaPrueba({ num: "R-2026-0002", rect: true });
    el.documento.tipo_rectificativa = "S";
    el.documento.rectificada = { nif: "89890001K", numero: "F-2026-0001", fecha: "04-12-2026", base: 145, cuota: 25.2, recargo: 0 };
    const reg = xmlRegistro(el, SISTEMA_PRUEBA);
    expect(reg).toContain("<sf:TipoRectificativa>S</sf:TipoRectificativa>");
    expect(reg).toContain("<sf:ImporteRectificacion><sf:BaseRectificada>145.00</sf:BaseRectificada><sf:CuotaRectificada>25.20</sf:CuotaRectificada></sf:ImporteRectificacion>");
    expect(validar("SuministroLR.xsd", sobreSoap(xmlRegFactu(OBLIGADO_PRUEBA, [reg])))).toBe("OK");
  }, 120_000);

  it("R5 (rectificativa de simplificada) sin Destinatarios es válida", () => {
    const el = altaPrueba({ num: "RT-2026-0001", rect: true });
    el.registro.tipo_factura = "R5";
    el.documento.receptor_nif = null;
    el.documento.receptor_nombre = null;
    const reg = xmlRegistro(el, SISTEMA_PRUEBA);
    expect(reg).toContain("<sf:TipoFactura>R5</sf:TipoFactura>");
    expect(reg).not.toContain("Destinatarios");
    expect(validar("SuministroLR.xsd", sobreSoap(xmlRegFactu(OBLIGADO_PRUEBA, [reg])))).toBe("OK");
  }, 120_000);

  it("sustitución sin base/cuota de la factura sustituida se rechaza antes de enviar", () => {
    const el = altaPrueba({ num: "R-2026-0003", rect: true });
    el.documento.tipo_rectificativa = "S";
    expect(() => xmlRegistro(el, SISTEMA_PRUEBA)).toThrow(ErrorValidacionXml);
  });

  it("F1 sigue exigiendo destinatario", () => {
    const el = altaPrueba();
    el.documento.receptor_nif = null;
    expect(() => xmlRegistro(el, SISTEMA_PRUEBA)).toThrow(ErrorValidacionXml);
  });
});
