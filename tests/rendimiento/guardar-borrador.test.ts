import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { funcionNoExiste, guardarBorrador, type CabeceraForm } from "@/features/facturacion/datos";
import { lineaVacia } from "@/features/facturacion/datos";

const cab: CabeceraForm = {
  tipo: "factura", tercero_id: null, proyecto_id: null, fecha_emision: "", fecha_vencimiento: "", forma_pago: "",
  iban_cobro: "", notas: "", documento_origen_id: null, rectifica_a_id: null, motivo_rectificacion: "", es_simplificada: false, tipo_rectificativa: "I",
};

/** Cliente mínimo: registra las llamadas; `rpcError` decide si la RPC existe. */
function falso(rpcError: { code?: string; message: string } | null) {
  const llamadas: string[] = [];
  const cadena = (t: string) => {
    const c: Record<string, unknown> = {};
    const fin = { data: t === "documento_lineas" ? [] : { id: "doc-respaldo" }, error: null };
    for (const m of ["insert", "update", "upsert", "delete", "select", "eq", "in", "single"]) {
      c[m] = () => { llamadas.push(`${t}.${m}`); return c; };
    }
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve(fin).then(ok);
    return c;
  };
  const sb = {
    rpc: async (fn: string) => { llamadas.push(`rpc:${fn}`); return rpcError ? { data: null, error: rpcError } : { data: "doc-rpc", error: null }; },
    from: (t: string) => cadena(t),
  } as unknown as SupabaseClient;
  return { sb, llamadas };
}

describe("guardarBorrador: RPC atómica con respaldo", () => {
  it("con la migración aplicada usa UNA sola llamada RPC", async () => {
    const { sb, llamadas } = falso(null);
    expect(await guardarBorrador(sb, "e1", null, cab, [lineaVacia()], false)).toBe("doc-rpc");
    expect(llamadas).toEqual(["rpc:guardar_borrador_documento"]);
  });
  it("si la función no existe (PGRST202) usa el guardado por pasos", async () => {
    const { sb, llamadas } = falso({ code: "PGRST202", message: "Could not find the function" });
    expect(await guardarBorrador(sb, "e1", null, cab, [lineaVacia()], false)).toBe("doc-respaldo");
    expect(llamadas).toContain("documentos.insert");
  });
  it("un error real de la RPC (p. ej. documento emitido) NO cae al respaldo: se propaga", async () => {
    const { sb, llamadas } = falso({ code: "55000", message: "El documento ya está emitido y no se puede modificar" });
    await expect(guardarBorrador(sb, "e1", "d1", cab, [], false)).rejects.toMatchObject({ code: "55000" });
    expect(llamadas).toEqual(["rpc:guardar_borrador_documento"]);
  });
  it("funcionNoExiste reconoce solo los códigos de función ausente", () => {
    expect(funcionNoExiste({ code: "PGRST202" })).toBe(true);
    expect(funcionNoExiste({ code: "42883" })).toBe(true);
    expect(funcionNoExiste({ code: "42501", message: "Sin permiso" })).toBe(false);
    expect(funcionNoExiste(null)).toBe(false);
  });
});
