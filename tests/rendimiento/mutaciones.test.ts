import { describe, expect, it } from "vitest";
import { esMutacion } from "@/lib/supabase/client";

const U = "https://x.supabase.co";

describe("esMutacion (qué peticiones caducan la caché de vistas)", () => {
  it("lecturas de tablas no invalidan", () => {
    expect(esMutacion("GET", `${U}/rest/v1/documentos?select=*`)).toBe(false);
    expect(esMutacion("HEAD", `${U}/rest/v1/gastos?select=id`)).toBe(false);
  });
  it("insert/update/upsert/delete de tablas invalidan", () => {
    for (const m of ["POST", "PATCH", "PUT", "DELETE", "post"]) expect(esMutacion(m, `${U}/rest/v1/gastos`)).toBe(true);
  });
  it("RPC de solo lectura no invalidan (evita bucles de recarga)", () => {
    for (const f of ["modelo_303", "resumen_panel", "vf_verificar_cadena", "vf_certificado_info", "regla_70"]) {
      expect(esMutacion("POST", `${U}/rest/v1/rpc/${f}`)).toBe(false);
    }
  });
  it("RPC que escriben invalidan", () => {
    for (const f of ["emitir_documento", "anular_factura", "marcar_vencidas", "guardar_borrador_documento"]) {
      expect(esMutacion("POST", `${U}/rest/v1/rpc/${f}`)).toBe(true);
    }
  });
  it("Auth, Storage y URLs inválidas no cuentan", () => {
    expect(esMutacion("POST", `${U}/auth/v1/token?grant_type=refresh_token`)).toBe(false);
    expect(esMutacion("POST", `${U}/storage/v1/object/tickets/a.jpg`)).toBe(false);
    expect(esMutacion("POST", "no es una url")).toBe(false);
  });
});
