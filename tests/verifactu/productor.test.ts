import { describe, expect, it } from "vitest";
import { problemasProductor } from "@/lib/verifactu/sistema";

describe("Validación del productor del SIF (VERIFACTU_PRODUCTOR_NIF / NOMBRE)", () => {
  it("sin variables: dos problemas, en cualquier entorno", () => {
    expect(problemasProductor("pruebas", {})).toHaveLength(2);
    expect(problemasProductor("produccion", {})).toHaveLength(2);
  });
  it("en producción rechaza un NIF con dígito de control incorrecto y no lo muestra", () => {
    const p = problemasProductor("produccion", { VERIFACTU_PRODUCTOR_NIF: "12345678A", VERIFACTU_PRODUCTOR_NOMBRE: "Productor SL" });
    expect(p).toHaveLength(1);
    expect(p[0]).not.toContain("12345678A");
  });
  it("en producción acepta un NIF válido", () => {
    expect(problemasProductor("produccion", { VERIFACTU_PRODUCTOR_NIF: "12345678Z", VERIFACTU_PRODUCTOR_NOMBRE: "Productor SL" })).toEqual([]);
  });
  it("en pruebas no exige el dígito de control (certificados de prueba de la AEAT)", () => {
    expect(problemasProductor("pruebas", { VERIFACTU_PRODUCTOR_NIF: "89890001K", VERIFACTU_PRODUCTOR_NOMBRE: "Pruebas" })).toEqual([]);
  });
});
