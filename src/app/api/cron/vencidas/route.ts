import { NextResponse, type NextRequest } from "next/server";
import { secretoCronValido } from "@/lib/cron/secreto";
import { rpcTrabajador, tokenTrabajador } from "@/lib/verifactu/servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Marca como vencidas las facturas enviadas cuyo vencimiento ya pasó (todas las empresas).
 * Solo con «Authorization: Bearer CRON_SECRET»; la base de datos vuelve a exigir el token del trabajador.
 * Respuesta: solo el recuento (nunca datos de facturas ni de clientes).
 */
export async function POST(req: NextRequest) {
  if (!secretoCronValido(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  try {
    const { data, error } = await rpcTrabajador()("cron_marcar_vencidas", { p_token: tokenTrabajador() });
    if (error) return NextResponse.json({ error: "No se pudo marcar las vencidas" }, { status: 500 });
    return NextResponse.json({ marcadas: Number(data ?? 0) });
  } catch {
    return NextResponse.json({ error: "Configuración incompleta en el servidor" }, { status: 500 });
  }
}
