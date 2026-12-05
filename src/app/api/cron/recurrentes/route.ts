import { NextResponse, type NextRequest } from "next/server";
import { secretoCronValido } from "@/lib/cron/secreto";
import { rpcTrabajador, tokenTrabajador } from "@/lib/verifactu/servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Genera las facturas (como BORRADOR) y los gastos (SIN VALIDAR) recurrentes cuya fecha ha llegado (migración 0019).
 * Nunca emite ni remite nada a la AEAT. Solo con «Authorization: Bearer CRON_SECRET»; la BD exige además el token del
 * trabajador. Respuesta: solo el recuento.
 */
export async function POST(req: NextRequest) {
  if (!secretoCronValido(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  try {
    const { data, error } = await rpcTrabajador()("generar_recurrencias", { p_token: tokenTrabajador() });
    if (error) return NextResponse.json({ error: "No se pudieron generar las recurrencias" }, { status: 500 });
    return NextResponse.json({ generadas: Number(data ?? 0) });
  } catch {
    return NextResponse.json({ error: "Configuración incompleta en el servidor" }, { status: 500 });
  }
}
