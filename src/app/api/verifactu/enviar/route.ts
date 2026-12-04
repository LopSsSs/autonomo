import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { procesarCola } from "@/lib/verifactu/procesar";
import { rpcTrabajador, tokenTrabajador, UUID } from "@/lib/verifactu/servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Remisión inmediata de los registros pendientes de la empresa del usuario (se llama justo después de emitir o
 * anular, y desde «Reintentar ahora»). Si no da tiempo o falla, la función programada lo reintenta cada minuto.
 */
export async function POST(req: NextRequest) {
  const { empresa_id } = (await req.json().catch(() => ({}))) as { empresa_id?: string };
  if (!empresa_id || !UUID.test(empresa_id)) return NextResponse.json({ error: "Empresa no válida" }, { status: 400 });
  const sb = await createClient();
  const { data: emp } = await sb.from("empresas").select("id,sif_modo").eq("id", empresa_id).maybeSingle();
  if (!emp) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  if (emp.sif_modo !== "verifactu") return NextResponse.json({ enviados: [] });
  try {
    const r = await procesarCola({ rpc: rpcTrabajador(), token: tokenTrabajador(), empresaId: empresa_id, presupuestoMs: 8_000, timeoutMs: 7_000, maxLotes: 1 });
    return NextResponse.json({ enviados: r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
