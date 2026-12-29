/** POST /api/piscinas/asistente — asistente general y de cuadros eléctricos. */
import { NextResponse } from "next/server";
import { esquemaPregunta, responder } from "@/lib/piscinas/asistente";
import { error, prepararIA } from "@/lib/piscinas/servidor";
import { primerError } from "@/lib/piscinas/validacion";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return error("Petición no válida", 400);
  }
  const datos = esquemaPregunta.safeParse(cuerpo);
  if (!datos.success) return error(primerError(datos.error), 400);
  const p = await prepararIA(datos.data.empresaId);
  if ("respuesta" in p) return p.respuesta;
  try {
    const r = await responder(p.sb, datos.data, p.clave, undefined, process.env.PISCINAS_GEMINI_MODEL?.trim());
    return r.ok ? NextResponse.json({ texto: r.texto }) : error(r.error, r.status);
  } catch (e) {
    return error(e instanceof Error ? e.message : "No se pudo responder", 500);
  }
}
