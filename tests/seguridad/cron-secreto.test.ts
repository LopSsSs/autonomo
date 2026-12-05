import { describe, expect, it } from "vitest";
import { secretoCronValido } from "@/lib/cron/secreto";

const S = "a".repeat(40);

describe("secretoCronValido (cabecera del cron, tiempo constante)", () => {
  it("acepta el secreto exacto con o sin «Bearer»", () => {
    expect(secretoCronValido(`Bearer ${S}`, S)).toBe(true);
    expect(secretoCronValido(S, S)).toBe(true);
  });
  it("rechaza secreto distinto, prefijo, vacío o ausente", () => {
    expect(secretoCronValido(`Bearer ${"b".repeat(40)}`, S)).toBe(false);
    expect(secretoCronValido(`Bearer ${S.slice(0, 39)}`, S)).toBe(false);
    expect(secretoCronValido(`Bearer ${S}x`, S)).toBe(false);
    expect(secretoCronValido("Bearer ", S)).toBe(false);
    expect(secretoCronValido(null, S)).toBe(false);
  });
  it("sin CRON_SECRET configurado o demasiado corto, nunca autoriza", () => {
    expect(secretoCronValido(`Bearer ${S}`, undefined)).toBe(false);
    expect(secretoCronValido("Bearer corto", "corto")).toBe(false);
    expect(secretoCronValido("Bearer ", "")).toBe(false);
  });
});
