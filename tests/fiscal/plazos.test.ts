import { describe, expect, it } from "vitest";
import { ajustarInhabil, avisosPlazos, calendarioAnio, diasRestantes, proximosPlazos } from "@/lib/fiscal";

describe("calendario fiscal", () => {
  it("el fin de semana se prorroga al lunes", () => {
    expect(ajustarInhabil("2026-03-28")).toBe("2026-03-30"); // sábado
    expect(ajustarInhabil("2026-03-29")).toBe("2026-03-30"); // domingo
    expect(ajustarInhabil("2026-03-27")).toBe("2026-03-27"); // viernes
  });

  it("el 347 acaba el último día de febrero (bisiesto incluido)", () => {
    const f = (anio: number) => calendarioAnio(anio).find((p) => p.modelo === "347")!;
    expect(f(2028).fin).toBe("2028-02-29");
    expect(f(2026).fin).toBe("2026-03-02"); // 28-feb-2026 es sábado → lunes 2 de marzo
    expect(f(2026).periodo).toBe("Ejercicio 2025");
  });

  it("303 y 130 del 4T hasta el 30 de enero; 111 y 115 hasta el 20", () => {
    const c = calendarioAnio(2026);
    const fin = (m: string) => c.find((p) => p.modelo === m && p.periodo === "4T 2025")!.fin;
    expect(fin("303")).toBe("2026-01-30");
    expect(fin("130")).toBe("2026-01-30");
    expect(fin("111")).toBe("2026-01-20");
    expect(fin("115")).toBe("2026-01-20");
  });

  it("trimestrales del 1T al 3T: 1–20 de abril, julio y octubre", () => {
    const c = calendarioAnio(2026).filter((p) => p.modelo === "303");
    expect(c.map((p) => [p.periodo, p.inicio, p.fin])).toEqual([
      ["4T 2025", "2026-01-01", "2026-01-30"],
      ["1T 2026", "2026-04-01", "2026-04-20"],
      ["2T 2026", "2026-07-01", "2026-07-20"],
      ["3T 2026", "2026-10-01", "2026-10-20"],
    ]);
  });

  it("la Renta va del 1 de abril al 30 de junio", () => {
    const r = calendarioAnio(2026).find((p) => p.modelo === "100")!;
    expect(r).toMatchObject({ inicio: "2026-04-01", fin: "2026-06-30", periodo: "Ejercicio 2025" });
  });
});

describe("cuenta atrás de plazos", () => {
  it("diasRestantes en días naturales (negativo si venció)", () => {
    expect(diasRestantes("2026-04-20", "2026-04-10")).toBe(10);
    expect(diasRestantes("2026-04-20", "2026-04-20")).toBe(0);
    expect(diasRestantes("2026-04-20", "2026-04-25")).toBe(-5);
  });

  it("no se desfasa con el cambio de hora (marzo y octubre)", () => {
    expect(diasRestantes("2026-04-01", "2026-03-25")).toBe(7);
    expect(diasRestantes("2026-11-01", "2026-10-20")).toBe(12);
  });

  it("plazo abierto: urgente si quedan ≤ 15 días", () => {
    const p = proximosPlazos("2026-04-10").find((x) => x.modelo === "303")!;
    expect(p).toMatchObject({ periodo: "1T 2026", estado: "abierto", diasRestantes: 10, urgente: true });
  });

  it("plazo próximo: aún no urgente", () => {
    const p = proximosPlazos("2026-06-20").find((x) => x.modelo === "303")!;
    expect(p).toMatchObject({ periodo: "2T 2026", estado: "proximo" });
    expect(p.urgente).toBe(false);
  });

  it("los vencidos solo se muestran si se pide", () => {
    expect(proximosPlazos("2026-04-25").some((p) => p.periodo === "1T 2026" && p.modelo === "303")).toBe(false);
    const v = proximosPlazos("2026-04-25", { incluirVencidos: true }).find((p) => p.periodo === "1T 2026" && p.modelo === "303");
    expect(v).toMatchObject({ estado: "vencido", urgente: false });
    expect(v!.diasRestantes).toBe(-5);
  });

  it("en diciembre aparecen los plazos de enero del año siguiente (30-ene-2027 es sábado → lunes 1 de febrero)", () => {
    const ps = proximosPlazos("2026-12-02");
    const t4 = ps.find((p) => p.modelo === "303" && p.periodo === "4T 2026")!;
    expect(t4.fin).toBe("2027-02-01");
    expect(t4.estado).toBe("proximo");
    expect(ps.find((p) => p.modelo === "390")).toBeDefined();
  });

  it("si está exento del 130 por la regla del 70 % se omite", () => {
    expect(proximosPlazos("2026-04-10", { exento130: true }).some((p) => p.modelo === "130")).toBe(false);
    expect(proximosPlazos("2026-04-10").some((p) => p.modelo === "130")).toBe(true);
  });

  it("filtra por modelos y ordena por vencimiento", () => {
    const ps = proximosPlazos("2026-04-10", { modelos: ["303", "111"] });
    expect(ps.every((p) => p.modelo === "303" || p.modelo === "111")).toBe(true);
    const fines = ps.map((p) => p.fin);
    expect([...fines].sort()).toEqual(fines);
  });

  it("avisos: solo plazos que vencen en ≤ 15 días", () => {
    const av = avisosPlazos(proximosPlazos("2026-04-10"));
    expect(av.some((a) => a.includes("Modelo 303") && a.includes("vence en 10 días"))).toBe(true);
    expect(avisosPlazos(proximosPlazos("2026-04-20")).some((a) => a.includes("vence HOY"))).toBe(true);
    expect(avisosPlazos(proximosPlazos("2026-04-19")).some((a) => a.includes("vence mañana"))).toBe(true);
  });
});
