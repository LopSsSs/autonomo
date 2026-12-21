import { describe, expect, it } from "vitest";
import {
  biometriaDisponible,
  detectarProveedorDesdeIdentidades,
  leerConfigBiometria,
  sesionBiometricaDesbloqueada,
} from "@/lib/auth/biometria";

describe("biometría WebAuthn", () => {
  it("detecta Google desde app_metadata.provider", () => {
    expect(detectarProveedorDesdeIdentidades([], "google")).toBe("google");
  });

  it("detecta Google desde identities cuando el usuario enlazó su cuenta", () => {
    expect(detectarProveedorDesdeIdentidades([{ provider: "email" }, { provider: "google" }], "email")).toBe("google");
  });

  it("devuelve email cuando no hay identidad de Google", () => {
    expect(detectarProveedorDesdeIdentidades([{ provider: "email" }], "email")).toBe("email");
    expect(detectarProveedorDesdeIdentidades(undefined, undefined)).toBe("email");
  });

  it("en entorno Node sin window devuelve false / null de forma segura", async () => {
    expect(await biometriaDisponible()).toBe(false);
    expect(leerConfigBiometria()).toBeNull();
    expect(sesionBiometricaDesbloqueada("user-1")).toBe(false);
  });
});
