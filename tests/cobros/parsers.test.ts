import { describe, expect, it } from "vitest";
import {
  decodificarTexto, esNorma43, huellaMovimiento, huellasUnicas, parseCSV, parseExtracto, parseFechaES, parseNorma43,
  parseNumeroES, sha256Hex, type MovimientoImportado,
} from "@/features/cobros/parsers";

describe("parseNumeroES · coma decimal y miles", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["1234,56", 1234.56],
    ["0,5", 0.5],
    ["12,5 €", 12.5],
    ["€ 1.000,00", 1000],
    ["1 234,56", 1234.56],
    ["1.234.567,89", 1234567.89],
    ["1.234", 1234], // en español el punto con 3 dígitos detrás es separador de miles
    ["1.234.567", 1234567],
    ["1,234.50", 1234.5], // formato inglés
    ["1,234,567.89", 1234567.89],
    ["1234.56", 1234.56], // decimal con punto (2 dígitos)
    ["1210", 1210],
    ["0,00", 0],
  ])("%s → %d", (entrada, esperado) => {
    expect(parseNumeroES(entrada)).toBe(esperado);
  });

  it.each([
    ["-1.234,56", -1234.56],
    ["-1234.56", -1234.56],
    ["-45,30", -45.3],
    ["−45,30", -45.3], // menos tipográfico
    ["(45,30)", -45.3], // contabilidad
    ["45,30-", -45.3], // signo detrás
    ["+1.210,00", 1210],
    ["  -0,01 ", -0.01],
  ])("negativo/signo %s → %d", (entrada, esperado) => {
    expect(parseNumeroES(entrada)).toBe(esperado);
  });

  it("devuelve NaN con texto sin cifras o vacío", () => {
    expect(parseNumeroES("")).toBeNaN();
    expect(parseNumeroES("   ")).toBeNaN();
    expect(parseNumeroES("abc")).toBeNaN();
    expect(parseNumeroES("€")).toBeNaN();
    expect(parseNumeroES("-")).toBeNaN();
  });
});

describe("parseFechaES · formatos españoles", () => {
  it.each([
    ["02/12/2026", "2026-12-02"],
    ["2/12/2026", "2026-12-02"],
    ["02-12-26", "2026-12-02"], // DD-MM-YY
    ["2-12-26", "2026-12-02"],
    ["02.12.2026", "2026-12-02"],
    ["31/12/2026", "2026-12-31"],
    ["2026-12-02", "2026-12-02"],
    ["2026-12-02T10:30:00", "2026-12-02"],
    ["29/02/2028", "2028-02-29"], // bisiesto
    ["  01/01/2026  ", "2026-01-01"],
    ["01/12/2026 10:45", "2026-12-01"],
  ])("%s → %s", (entrada, esperado) => {
    expect(parseFechaES(entrada)).toBe(esperado);
  });

  it.each(["hola", "", "32/12/2026", "00/12/2026", "15/13/2026", "29/02/2027", "31/04/2026", "2026-13-01", "12/2026", "1/2/20266"])(
    "fecha imposible o mal formada «%s» → null",
    (entrada) => {
      expect(parseFechaES(entrada)).toBeNull();
    },
  );
});

describe("parseCSV", () => {
  it("con cabecera y punto y coma", () => {
    const r = parseCSV("Fecha;Concepto;Importe\n01/12/2026;Transferencia Taller Moreno;1.210,00\n02/12/2026;Recibo luz;-45,30");
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ fecha: "2026-12-01", importe: 1210, concepto: "Transferencia Taller Moreno" });
    expect(r[1].importe).toBe(-45.3);
  });

  it("separa por coma con importes entrecomillados y conceptos con comas", () => {
    const r = parseCSV('Fecha,Concepto,Importe\n01/12/2026,"Pago, taller Moreno","-1.234,56"');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fecha: "2026-12-01", concepto: "Pago, taller Moreno", importe: -1234.56 });
  });

  it("separa por tabulador, tolera BOM y saltos CRLF", () => {
    const r = parseCSV("﻿Fecha\tDescripción\tImporte\r\n03-12-26\tIngreso cliente\t500,00\r\n");
    expect(r).toEqual([{ cuenta: null, fecha: "2026-12-03", importe: 500, concepto: "Ingreso cliente", referencia: "" }]);
  });

  it("detecta columnas por nombre aunque estén en otro orden y lee la referencia", () => {
    const r = parseCSV("Importe;Referencia;Fecha;Concepto\n-20,00;REF-9;04/12/2026;Comisión");
    expect(r[0]).toMatchObject({ fecha: "2026-12-04", importe: -20, concepto: "Comisión", referencia: "REF-9" });
  });

  it("sin cabecera usa fecha;concepto;importe", () => {
    const r = parseCSV("01/12/2026;Cuota autónomo;-294,00\n02/12/2026;Cliente A;1.000,00");
    expect(r.map((m) => m.importe)).toEqual([-294, 1000]);
  });

  it("devoluciones: importe positivo en un concepto de devolución y negativo en cargos", () => {
    const r = parseCSV("Fecha;Concepto;Importe\n05/12/2026;Devolución recibo luz;45,30\n06/12/2026;Cargo recibo luz;(45,30)");
    expect(r.map((m) => m.importe)).toEqual([45.3, -45.3]);
  });

  it("ignora líneas vacías, sin fecha válida, sin importe o con fechas imposibles", () => {
    const r = parseCSV([
      "Fecha;Concepto;Importe",
      "",
      "   ",
      "01/12/2026;Válida;10,00",
      "esto no es un movimiento",
      "32/12/2026;Fecha imposible;5,00",
      "02/12/2026;Sin importe;",
      "03/12/2026;Importe basura;abc",
      "04/12/2026;Otra válida;-1,50",
    ].join("\n"));
    expect(r.map((m) => m.concepto)).toEqual(["Válida", "Otra válida"]);
  });

  it("conserva las líneas duplicadas (la deduplicación se hace por huella)", () => {
    const r = parseCSV("Fecha;Concepto;Importe\n01/12/2026;Café;-1,20\n01/12/2026;Café;-1,20");
    expect(r).toHaveLength(2);
  });

  it("entradas vacías devuelven []", () => {
    expect(parseCSV("")).toEqual([]);
    expect(parseCSV("\n\n")).toEqual([]);
    expect(parseCSV("Fecha;Concepto;Importe")).toEqual([]);
  });
});

/** Registros de Norma 43 de longitud fija (80). */
const r11 = (cuenta = "2100" + "0418" + "0200051332") => "11" + cuenta + " ".repeat(58);
const r22 = (fecha: string, signo: "1" | "2", centimos: string, ref = "REF123456789") =>
  "22" + "    " + "0000" + fecha + fecha + "00000" + signo + centimos + "0000000001" + ref + " ".repeat(16);
const r23 = (texto: string) => "23" + "01" + texto.padEnd(76, " ");

describe("parseNorma43", () => {
  it("lee cuenta, fecha, signo e importe", () => {
    const n43 = [
      "11" + "2100" + "0418" + "0200051332" + " ".repeat(50),
      "22" + "    " + "0000" + "261201" + "261201" + "00000" + "2" + "00000000121000" + "0000000001" + "REF123456789" + " ".repeat(16),
      "23" + "01" + "TRANSFERENCIA TALLER MORENO" + " ".repeat(30),
    ].join("\n");
    const r = parseNorma43(n43);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fecha: "2026-12-01", importe: 1210 });
    expect(r[0].concepto).toContain("TALLER MORENO");
  });

  it("clave 1 = debe (negativo) y 2 = haber (positivo); importes con céntimos", () => {
    const r = parseNorma43([r11(), r22("261201", "1", "00000000004530"), r22("261202", "2", "00000000100001"), r11()].join("\r\n"));
    expect(r.map((m) => m.importe)).toEqual([-45.3, 1000.01]);
    expect(r[0].cuenta).toBe("2100041802" + "00051332");
  });

  it("une varios conceptos complementarios (registro 23) al último movimiento", () => {
    const r = parseNorma43([r11(), r22("261203", "2", "00000000050000"), r23("PRIMERA PARTE"), r23("SEGUNDA PARTE")].join("\n"));
    expect(r[0].concepto).toBe("PRIMERA PARTE SEGUNDA PARTE");
  });

  it("año de dos cifras: <70 es 20xx y >=70 es 19xx", () => {
    const r = parseNorma43([r11(), r22("261201", "2", "00000000000100"), r22("991231", "2", "00000000000100")].join("\n"));
    expect(r.map((m) => m.fecha)).toEqual(["2026-12-01", "1999-12-31"]);
  });

  it("descarta registros 22 malformados, con importe en blanco o fecha imposible", () => {
    const r = parseNorma43([
      r11(),
      r22("261201", "2", "00000000010000"),
      "22" + " ".repeat(20), // truncado
      r22("261301", "2", "00000000010000"), // mes 13
      r22("261202", "2", "              "), // importe en blanco
      r22("261203", "2", "0000000001XXXX"), // importe no numérico
      "",
      "texto cualquiera",
    ].join("\n"));
    expect(r).toHaveLength(1);
    expect(r[0].importe).toBe(100);
  });

  it("un 23 sin movimiento previo no rompe nada", () => {
    expect(parseNorma43(r23("HUÉRFANO"))).toEqual([]);
    expect(parseNorma43("")).toEqual([]);
  });
});

describe("esNorma43 y parseExtracto", () => {
  it("distingue Norma 43 de CSV", () => {
    expect(esNorma43(r11() + "\n" + r22("261201", "2", "00000000010000"))).toBe(true);
    expect(esNorma43("Fecha;Concepto;Importe\n01/12/2026;x;1,00")).toBe(false);
    expect(esNorma43("﻿" + r11())).toBe(true);
  });

  it("CSV: aplica la cuenta por defecto y cuenta las líneas omitidas", () => {
    const e = parseExtracto("Fecha;Concepto;Importe\n01/12/2026;Ok;10,00\nbasura\n02/12/2026;Ok 2;-5,00", " ES12 3456 ");
    expect(e.formato).toBe("csv");
    expect(e.movimientos).toHaveLength(2);
    expect(e.movimientos[0]).toMatchObject({ cuenta_iban: "ES12 3456", origen: "csv", importe: 10 });
    expect(e.omitidas).toBe(1);
    expect(e.avisos).toEqual([]);
  });

  it("CSV sin cuenta por defecto deja cuenta_iban en null", () => {
    expect(parseExtracto("Fecha;Concepto;Importe\n01/12/2026;Ok;10,00").movimientos[0].cuenta_iban).toBeNull();
  });

  it("Norma 43 trae su propia cuenta y origen norma43", () => {
    const e = parseExtracto([r11(), r22("261201", "2", "00000000010000")].join("\n"), "OTRA");
    expect(e.formato).toBe("norma43");
    expect(e.movimientos[0]).toMatchObject({ cuenta_iban: "2100041802" + "00051332", origen: "norma43", importe: 100 });
  });

  it("avisa si no reconoce ningún movimiento", () => {
    const e = parseExtracto("esto no es un extracto\notra línea");
    expect(e.movimientos).toHaveLength(0);
    expect(e.avisos).toHaveLength(1);
  });
});

describe("decodificarTexto", () => {
  it("UTF-8 válido", () => {
    expect(decodificarTexto(new TextEncoder().encode("Devolución año").buffer as ArrayBuffer)).toBe("Devolución año");
  });
  it("cae a Windows-1252 cuando no es UTF-8 (extractos de bancos españoles)", () => {
    const bytes = new Uint8Array([0x44, 0x65, 0x76, 0x6f, 0x6c, 0x75, 0x63, 0x69, 0xf3, 0x6e]); // «Devolución» en cp1252
    expect(decodificarTexto(bytes.buffer as ArrayBuffer)).toBe("Devolución");
  });
});

describe("huellas y duplicados", () => {
  const mov = (p: Partial<MovimientoImportado> = {}): MovimientoImportado => ({
    cuenta_iban: "ES00", fecha: "2026-12-01", importe: -1.2, concepto: "Café", referencia: "", origen: "csv", ...p,
  });

  it("sha256Hex es el SHA-256 estándar", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("huellaMovimiento es determinista y sensible a cada campo", async () => {
    const base = { cuenta: "A", fecha: "2026-12-01", importe: 10, concepto: "x", referencia: "r" };
    const h = await huellaMovimiento(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await huellaMovimiento({ ...base })).toBe(h);
    expect(await huellaMovimiento({ ...base, importe: 10.01 })).not.toBe(h);
    expect(await huellaMovimiento({ ...base, fecha: "2026-12-02" })).not.toBe(h);
    expect(await huellaMovimiento({ ...base, cuenta: null })).not.toBe(h);
  });

  it("huellasUnicas distingue movimientos idénticos del mismo extracto y es estable entre ejecuciones", async () => {
    const lote = [mov(), mov(), mov(), mov({ importe: -3 })];
    const a = await huellasUnicas(lote);
    const b = await huellasUnicas(lote);
    expect(new Set(a).size).toBe(4);
    expect(a).toEqual(b);
  });

  it("la primera aparición no cambia al añadir más duplicados (reimportar no duplica)", async () => {
    const una = await huellasUnicas([mov()]);
    const dos = await huellasUnicas([mov(), mov()]);
    expect(dos[0]).toBe(una[0]);
  });

  it("huellasUnicas de lista vacía es []", async () => {
    expect(await huellasUnicas([])).toEqual([]);
  });
});
