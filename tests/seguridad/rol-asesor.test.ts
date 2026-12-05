import { describe, expect, it } from "vitest";
import { esRol, puedeEscribir } from "@/components/providers/empresa-provider";

describe("Rol asesor en la interfaz", () => {
  it("el asesor no puede escribir; el resto de roles sí", () => {
    expect(puedeEscribir("asesor")).toBe(false);
    expect(puedeEscribir("owner")).toBe(true);
    expect(puedeEscribir("admin")).toBe(true);
    expect(puedeEscribir("member")).toBe(true);
  });
  it("esRol reconoce los cuatro roles y rechaza el resto", () => {
    expect(["owner", "admin", "member", "asesor"].every(esRol)).toBe(true);
    expect(esRol("root")).toBe(false);
    expect(esRol(null)).toBe(false);
  });
});
