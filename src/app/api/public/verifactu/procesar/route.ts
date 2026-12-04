import { NextResponse, type NextRequest } from "next/server";
import { procesarCola } from "@/lib/verifactu/procesar";
import { rpcTrabajador, tokenTrabajador, tokenValido } from "@/lib/verifactu/servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/** Procesa la cola de remisión de todas las empresas. Solo con «Authorization: Bearer VERIFACTU_WORKER_TOKEN». */
export async function POST(req: NextRequest) {
  if (!tokenValido(req.headers.get("authorization"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    const r = await procesarCola({ rpc: rpcTrabajador(), token: tokenTrabajador(), presupuestoMs: 8_000, timeoutMs: 7_000 });
    return NextResponse.json({ lotes: r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
