import { describe, expect, it } from "vitest";
import {
  biometriaDisponible,
  detectarProveedorDesdeIdentidades,
  ErrorCancelacionBiometria,
  esCancelacionBiometria,
  guardarCredencialNavegador,
  leerConfigBiometria,
  sesionBiometricaDesbloqueada,
  soporteWebAuthn,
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
    expect(soporteWebAuthn()).toBe(false);
    expect(await biometriaDisponible()).toBe(false);
    expect(leerConfigBiometria()).toBeNull();
    expect(sesionBiometricaDesbloqueada("user-1")).toBe(false);
    await expect(guardarCredencialNavegador("a@b.com", "secreto")).resolves.toBeUndefined();
  });

  it("distingue la cancelación biométrica de otros errores", () => {
    expect(esCancelacionBiometria(new ErrorCancelacionBiometria())).toBe(true);
    expect(esCancelacionBiometria(new Error("otro"))).toBe(false);
    expect(esCancelacionBiometria(null)).toBe(false);
  });
});
