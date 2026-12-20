import { describe, expect, it } from "vitest";
import { detectarDuplicadosContactos, normalizarTelefono } from "@/lib/campanas/duplicados";
import type { ContactoCampana } from "@/lib/campanas/tipos";

function mk(id: string, parcial: Partial<ContactoCampana> = {}): ContactoCampana {
  return {
    id,
    empresa_id: "emp-1",
    email: `${id}@ejemplo.es`,
    nombre: "",
    empresa_nombre: "",
    telefono: "",
    telefono2: "",
    origen: "excel.xlsx",
    limpieza: "no",
    created_at: "2026-12-01T10:00:00Z",
    ...parcial,
  };
}

describe("normalizarTelefono", () => {
  it("normaliza espacios, guiones y prefijo +34", () => {
    expect(normalizarTelefono("+34 600-123-456")).toBe("600123456");
    expect(normalizarTelefono("0034 952 11 22 33")).toBe("952112233");
    expect(normalizarTelefono("12345")).toBe("");
  });
});

describe("detectarDuplicadosContactos", () => {
  it("detecta duplicados por teléfono y conserva el contacto más completo / limpio", () => {
    const a = mk("1", { email: "info@obra.es", nombre: "", empresa_nombre: "Obras Sur", telefono: "600 111 222", limpieza: "no" });
    const b = mk("2", { email: "carlos@obra.es", nombre: "Carlos Ruiz", empresa_nombre: "Obras Sur S.L.", telefono: "+34 600111222", limpieza: "hecha" });
    const c = mk("3", { email: "otro@distinto.es", nombre: "Ana", empresa_nombre: "Otra", telefono: "699 000 000" });

    const res = detectarDuplicadosContactos([a, b, c]);
    expect(res.idsEliminar).toEqual(["1"]);
    expect(res.grupos).toHaveLength(1);
    expect(res.grupos[0]?.conservar.id).toBe("2");
  });

  it("detecta duplicados por mismo nombre y empresa ignorando tildes y mayúsculas", () => {
    const a = mk("1", { email: "a@uno.es", nombre: "José María", empresa_nombre: "Construcciones López", limpieza: "hecha" });
    const b = mk("2", { email: "b@uno.es", nombre: "JOSE MARIA", empresa_nombre: "construcciones lopez", limpieza: "no" });

    const res = detectarDuplicadosContactos([a, b]);
    expect(res.idsEliminar).toEqual(["2"]);
    expect(res.grupos[0]?.motivo).toBe("nombre_empresa");
  });

  it("solo agrupa por misma empresa cuando incluirMismaEmpresa está activo", () => {
    const a = mk("1", { email: "info@promotora.es", nombre: "Luis", empresa_nombre: "Promotora Costa" });
    const b = mk("2", { email: "admin@promotora.es", nombre: "Marta", empresa_nombre: "Promotora Costa" });

    expect(detectarDuplicadosContactos([a, b]).idsEliminar).toEqual([]);
    const conEmpresa = detectarDuplicadosContactos([a, b], { incluirMismaEmpresa: true });
    expect(conEmpresa.idsEliminar).toHaveLength(1);
    expect(conEmpresa.grupos[0]?.motivo).toBe("empresa");
  });
});
