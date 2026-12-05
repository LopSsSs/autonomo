import { describe, expect, it } from "vitest";
import { primeraRepeticion, sumarMeses } from "@/features/recurrencias/fechas";

describe("Fechas de recurrencias", () => {
  it("suma meses respetando el fin de mes y los bisiestos", () => {
    expect(sumarMeses("2026-01-31", 1)).toBe("2026-02-28");
    expect(sumarMeses("2028-01-31", 1)).toBe("2028-02-29");
    expect(sumarMeses("2026-11-15", 3)).toBe("2027-02-15");
    expect(sumarMeses("2026-12-05", 12)).toBe("2027-12-05");
  });
  it("la primera repetición siempre cae después de hoy y se calcula desde la fecha original (sin deriva)", () => {
    expect(primeraRepeticion("2026-01-31", "mensual", "2026-03-30")).toBe("2026-03-31");
    expect(primeraRepeticion("2026-12-05", "mensual", "2026-12-05")).toBe("2027-01-05");
    expect(primeraRepeticion("2025-06-01", "trimestral", "2026-12-05")).toBe("2027-03-01");
    expect(primeraRepeticion("2020-02-29", "anual", "2026-12-05")).toBe("2027-02-28");
  });
});
