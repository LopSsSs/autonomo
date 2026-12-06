import { describe, expect, it } from "vitest";
import { calendarioAnio, proximosPlazos } from "@/lib/fiscal";
import { diaEpoca } from "@/lib/fiscal/util";

describe("fecha límite de domiciliación bancaria (Orden EHA/1658/2009 art. 3.2 y Anexo II)", () => {
  it("2026: asigna día 15 en trimestrales, 25 de enero en 303/130 4T y 25 de junio en Renta 100", () => {
    const c = calendarioAnio(2026);
    const buscar = (modelo: string, periodo: string) => c.find((p) => p.modelo === modelo && p.periodo === periodo)!;

    // 4T 2025 (vencimientos 20 y 30 de enero de 2026 caen en martes y viernes hábiles)
    expect(buscar("303", "4T 2025").finDomiciliacion).toBe("2026-01-25");
    expect(buscar("130", "4T 2025").finDomiciliacion).toBe("2026-01-25");
    expect(buscar("111", "4T 2025").finDomiciliacion).toBe("2026-01-15");
    expect(buscar("115", "4T 2025").finDomiciliacion).toBe("2026-01-15");

    // 1T, 2T y 3T 2026 (20-abr lunes, 20-jul lunes, 20-oct martes: todos hábiles)
    for (const [periodo, mes] of [
      ["1T 2026", "04"],
      ["2T 2026", "07"],
      ["3T 2026", "10"],
    ]) {
      for (const m of ["303", "130", "111", "115"]) {
        expect(buscar(m, periodo).finDomiciliacion).toBe(`2026-${mes}-15`);
      }
    }

    // Renta 100 (30-jun-2026 martes hábil)
    expect(buscar("100", "Ejercicio 2025").finDomiciliacion).toBe("2026-06-25");
  });

  it("los modelos informativos sin ingreso (390, 347, 190, 180, 349) no llevan finDomiciliacion", () => {
    const c = calendarioAnio(2026);
    const informativos = c.filter((p) => ["390", "347", "190", "180", "349"].includes(p.modelo));
    expect(informativos.length).toBeGreaterThan(0);
    for (const p of informativos) {
      expect(p.finDomiciliacion).toBeUndefined();
    }
  });

  it("si el fin del plazo general cae en inhábil, la domiciliación se desplaza el mismo número de días (art. 3.2)", () => {
    // 4T 2026 (enero 2027): 30-ene-2027 es sábado -> fin = lunes 1-feb (+2 días) -> 25-ene + 2 = 27-ene
    const c2027 = calendarioAnio(2027);
    const m303_4t = c2027.find((p) => p.modelo === "303" && p.periodo === "4T 2026")!;
    expect(m303_4t.fin).toBe("2027-02-01");
    expect(m303_4t.finDomiciliacion).toBe("2027-01-27");
    const m130_4t = c2027.find((p) => p.modelo === "130" && p.periodo === "4T 2026")!;
    expect(m130_4t.finDomiciliacion).toBe("2027-01-27");

    // 1T y 2T 2025: 20-abr-2025 y 20-jul-2025 caen en domingo -> fin día 21 (+1 día) -> dom día 16
    const c2025 = calendarioAnio(2025);
    expect(c2025.find((p) => p.modelo === "303" && p.periodo === "1T 2025")).toMatchObject({
      fin: "2025-04-21",
      finDomiciliacion: "2025-04-16",
    });
    expect(c2025.find((p) => p.modelo === "111" && p.periodo === "2T 2025")).toMatchObject({
      fin: "2025-07-21",
      finDomiciliacion: "2025-07-16",
    });

    // Renta 2029: 30-jun-2029 es sábado -> fin = lunes 2-jul (+2 días) -> 25-jun + 2 = 27-jun
    const c2029 = calendarioAnio(2029);
    expect(c2029.find((p) => p.modelo === "100")).toMatchObject({
      fin: "2029-07-02",
      finDomiciliacion: "2029-06-27",
    });
  });

  it("si el día 15 es inhábil (Viernes Santo 2022) pero el día 20 es hábil, mantiene el margen de 5 días naturales", () => {
    const c2022 = calendarioAnio(2022);
    const m303_1t = c2022.find((p) => p.modelo === "303" && p.periodo === "1T 2022")!;
    expect(m303_1t.fin).toBe("2022-04-20");
    expect(m303_1t.finDomiciliacion).toBe("2022-04-15");
  });

  it("invariante: todo plazo con domiciliación mantiene exactamente 5 días naturales antes de fin (2024-2030)", () => {
    for (let anio = 2024; anio <= 2030; anio++) {
      for (const p of calendarioAnio(anio)) {
        if (["303", "130", "111", "115", "100"].includes(p.modelo)) {
          expect(p.finDomiciliacion).toBeDefined();
          expect(diaEpoca(p.fin) - diaEpoca(p.finDomiciliacion!)).toBe(5);
        } else {
          expect(p.finDomiciliacion).toBeUndefined();
        }
      }
    }
  });

  it("proximosPlazos conserva finDomiciliacion en modelos con ingreso y la omite en informativos", () => {
    const ps = proximosPlazos("2026-04-10");
    expect(ps.find((p) => p.modelo === "303" && p.periodo === "1T 2026")?.finDomiciliacion).toBe("2026-04-15");
    expect(ps.find((p) => p.modelo === "100")?.finDomiciliacion).toBe("2026-06-25");
    expect(ps.find((p) => p.modelo === "349" && p.periodo === "1T 2026")?.finDomiciliacion).toBeUndefined();
  });
});
