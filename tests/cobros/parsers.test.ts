import { describe, expect, it } from "vitest";
import { parseCSV, parseFechaES, parseNorma43, parseNumeroES } from "@/features/cobros/parsers";

describe("parseNumeroES", () => {
  it("formatos españoles e ingleses", () => {
    expect(parseNumeroES("1.234,56")).toBe(1234.56);
    expect(parseNumeroES("-1234.56")).toBe(-1234.56);
    expect(parseNumeroES("12,5 €")).toBe(12.5);
    expect(parseNumeroES("1,234.50")).toBe(1234.5);
  });
});
describe("parseFechaES", () => {
  it("convierte a ISO", () => {
    expect(parseFechaES("02/12/2026")).toBe("2026-12-02");
    expect(parseFechaES("2-12-26")).toBe("2026-12-02");
    expect(parseFechaES("2026-12-02")).toBe("2026-12-02");
    expect(parseFechaES("hola")).toBeNull();
  });
});
describe("parseCSV", () => {
  it("con cabecera y punto y coma", () => {
    const r = parseCSV("Fecha;Concepto;Importe\n01/12/2026;Transferencia Taller Moreno;1.210,00\n02/12/2026;Recibo luz;-45,30");
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ fecha: "2026-12-01", importe: 1210, concepto: "Transferencia Taller Moreno" });
    expect(r[1].importe).toBe(-45.3);
  });
});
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
});