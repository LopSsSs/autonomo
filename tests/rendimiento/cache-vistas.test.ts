import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  _tamanoCache, claveVista, estaCaducada, fijarAmbito, invalidarVistas, leerEstado, purgarCache, revalidar, serializarFiltros, suscribir,
} from "@/lib/cache-vistas";

const A = { userId: "u1", empresaId: "e1" };
const B = { userId: "u1", empresaId: "e2" };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("cache-vistas", () => {
  beforeEach(() => purgarCache());

  it("serializa filtros de forma estable (orden de claves e undefined)", () => {
    expect(serializarFiltros({ b: 1, a: "x" })).toBe(serializarFiltros({ a: "x", b: 1 }));
    expect(serializarFiltros({ a: 1, b: undefined })).toBe(serializarFiltros({ a: 1 }));
    expect(serializarFiltros({ a: [1, { z: 2, y: 3 }] })).toBe('{"a":[1,{"y":3,"z":2}]}');
  });

  it("la clave aísla usuario, empresa, vista y filtros", () => {
    const k = claveVista(A, "gastos", { desde: "2026-01-01" });
    expect(k).not.toBe(claveVista(B, "gastos", { desde: "2026-01-01" }));
    expect(k).not.toBe(claveVista({ userId: "u2", empresaId: "e1" }, "gastos", { desde: "2026-01-01" }));
    expect(k).not.toBe(claveVista(A, "panel", { desde: "2026-01-01" }));
    expect(k).not.toBe(claveVista(A, "gastos", { desde: "2026-04-01" }));
  });

  it("guarda el dato y no relanza la carga mientras no caduque", async () => {
    fijarAmbito(A.userId, A.empresaId);
    const k = claveVista(A, "gastos", {});
    const cargar = vi.fn(async () => [1, 2]);
    await revalidar(k, cargar);
    await revalidar(k, cargar);
    expect(cargar).toHaveBeenCalledTimes(1);
    expect(leerEstado<number[]>(k).datos).toEqual([1, 2]);
    expect(estaCaducada(k)).toBe(false);
  });

  it("comparte la petición en vuelo (sin consultas duplicadas)", async () => {
    fijarAmbito(A.userId, A.empresaId);
    const k = claveVista(A, "panel", { anio: 2026 });
    let resolver!: (v: string) => void;
    const cargar = vi.fn(() => new Promise<string>((r) => (resolver = r)));
    const p1 = revalidar(k, cargar);
    const p2 = revalidar(k, cargar, true);
    resolver("ok");
    expect(await p1).toBe("ok");
    expect(await p2).toBe("ok");
    expect(cargar).toHaveBeenCalledTimes(1);
  });

  it("descarta el resultado si durante la carga se cambia de empresa (sin fuga entre empresas)", async () => {
    fijarAmbito(A.userId, A.empresaId);
    const k = claveVista(A, "clientes", {});
    let resolver!: (v: string[]) => void;
    const desub = suscribir(k, () => {});
    const p = revalidar(k, () => new Promise<string[]>((r) => (resolver = r)));
    fijarAmbito(B.userId, B.empresaId);
    resolver(["cliente de A"]);
    await p;
    expect(leerEstado(k).datos).toBeUndefined();
    desub();
  });

  it("al cambiar de empresa o cerrar sesión no queda ningún dato visible", async () => {
    fijarAmbito(A.userId, A.empresaId);
    const k = claveVista(A, "cobros", {});
    const avisos = vi.fn();
    const desub = suscribir(k, avisos);
    await revalidar(k, async () => ({ pendiente: 100 }));
    expect(leerEstado(k).datos).toEqual({ pendiente: 100 });
    purgarCache();
    expect(leerEstado(k).datos).toBeUndefined();
    expect(estaCaducada(k)).toBe(true);
    await tick();
    expect(avisos).toHaveBeenCalled();
    desub();
  });

  it("invalidarVistas caduca solo las vistas indicadas y cambia la instantánea (React repinta)", async () => {
    fijarAmbito(A.userId, A.empresaId);
    const kg = claveVista(A, "gastos", {});
    const kp = claveVista(A, "panel", {});
    await revalidar(kg, async () => 1);
    await revalidar(kp, async () => 2);
    const antes = leerEstado(kg);
    invalidarVistas("gastos");
    expect(estaCaducada(kg)).toBe(true);
    expect(estaCaducada(kp)).toBe(false);
    expect(leerEstado(kg)).not.toBe(antes);
    expect(leerEstado(kg).datos).toBe(1); // el dato viejo sigue visible mientras revalida
  });

  it("guarda el error sin perder el último dato bueno", async () => {
    fijarAmbito(A.userId, A.empresaId);
    const k = claveVista(A, "fiscal", {});
    await revalidar(k, async () => "bueno");
    await revalidar(k, async () => {
      throw new Error("sin red");
    }, true);
    expect(leerEstado(k).datos).toBe("bueno");
    expect(leerEstado(k).error).toBe("sin red");
  });

  it("no crece sin límite (LRU de vistas no montadas)", async () => {
    fijarAmbito(A.userId, A.empresaId);
    for (let i = 0; i < 200; i++) await revalidar(claveVista(A, "gastos", { pagina: i }), async () => i);
    expect(_tamanoCache()).toBeLessThanOrEqual(60);
  });
});
