import { beforeEach, describe, expect, it } from "vitest";
import { _vaciarLimites, claveLimite, dentroDelLimite, dentroLimiteMemoria, ipCliente, type RpcLimite } from "@/lib/seguridad/limite";

beforeEach(() => _vaciarLimites());

describe("límite de peticiones", () => {
  it("la clave es un SHA-256 hex y no contiene la IP", () => {
    const k = claveLimite("/api/public/firmar", "203.0.113.7");
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toContain("203.0.113.7");
    expect(claveLimite("/a", "1.1.1.1")).not.toBe(claveLimite("/a", "1.1.1.2"));
  });
  it("respaldo en memoria: deja pasar hasta el máximo y corta después; la ventana se reinicia", () => {
    const k = "x".repeat(64);
    for (let i = 0; i < 3; i++) expect(dentroLimiteMemoria(k, 3, 60, 1_000)).toBe(true);
    expect(dentroLimiteMemoria(k, 3, 60, 1_000)).toBe(false);
    expect(dentroLimiteMemoria(k, 3, 60, 61_001)).toBe(true);
  });
  it("usa la respuesta de la BD cuando existe la función", async () => {
    const rpc: RpcLimite = async () => ({ data: false, error: null });
    expect(await dentroDelLimite(rpc, "k".repeat(64), 10, 60)).toBe(false);
  });
  it("si la función no existe o la BD falla, aplica el límite en memoria (nunca queda sin límite)", async () => {
    const rpc: RpcLimite = async () => ({ data: null, error: { code: "PGRST202", message: "no existe" } });
    const k = "m".repeat(64);
    expect(await dentroDelLimite(rpc, k, 2, 60)).toBe(true);
    expect(await dentroDelLimite(rpc, k, 2, 60)).toBe(true);
    expect(await dentroDelLimite(rpc, k, 2, 60)).toBe(false);
    const roto: RpcLimite = () => Promise.reject(new Error("red"));
    expect(await dentroDelLimite(roto, "r".repeat(64), 1, 60)).toBe(true);
    expect(await dentroDelLimite(roto, "r".repeat(64), 1, 60)).toBe(false);
  });
});

describe("ipCliente: la IP no se puede falsificar con x-forwarded-for", () => {
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
  it("prefiere la IP que fija Netlify aunque el cliente envíe x-forwarded-for", () => {
    expect(ipCliente(h({ "x-nf-client-connection-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }))).toBe("203.0.113.7");
  });
  it("sin cabecera de Netlify toma el ÚLTIMO salto de x-forwarded-for, no el primero", () => {
    expect(ipCliente(h({ "x-forwarded-for": "6.6.6.6, 198.51.100.4" }))).toBe("198.51.100.4");
  });
  it("rechaza valores que no son una IP", () => {
    expect(ipCliente(h({ "x-forwarded-for": "<script>" }))).toBeNull();
    expect(ipCliente(h({}))).toBeNull();
  });
});
