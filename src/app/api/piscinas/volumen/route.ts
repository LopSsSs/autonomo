/** POST /api/piscinas/volumen — estima medidas de una piscina a partir de una foto. No guarda nada. */
import { NextResponse } from "next/server";
import { coincideFirma } from "@/lib/scanner/claude-ocr";
import { interpretarEstimacion } from "@/lib/piscinas/estimacion";
import { preguntarGemini } from "@/lib/piscinas/gemini";
import { PROMPT_VOLUMEN } from "@/lib/piscinas/prompts";
import { error, prepararIA } from "@/lib/piscinas/servidor";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const largo = Number(req.headers.get("content-length"));
  if (!Number.isFinite(largo) || largo <= 0 || largo > MAX_BYTES + 64 * 1024) return error("La foto es demasiado grande", 413);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return error("Petición no válida", 400);
  }
  const p = await prepararIA(form.get("empresaId"));
  if ("respuesta" in p) return p.respuesta;

  const foto = form.get("foto");
  if (!(foto instanceof File) || foto.size === 0 || foto.size > MAX_BYTES) return error("Falta la foto o es demasiado grande", 400);
  const bytes = new Uint8Array(await foto.arrayBuffer());
  if (foto.type !== "image/jpeg" || !coincideFirma(bytes, "image/jpeg")) return error("Formato de foto no admitido", 415);
  const referencia = String(form.get("referencia") ?? "").trim().slice(0, 500);

  const r = await preguntarGemini({
    clave: p.clave, sistema: PROMPT_VOLUMEN, json: true, modelo: process.env.PISCINAS_GEMINI_MODEL?.trim(),
    turnos: [{ role: "user", parts: [
      { inline_data: { mime_type: "image/jpeg", data: Buffer.from(bytes).toString("base64") } },
      { text: referencia ? `Medida de referencia: «${referencia}»` : "No hay medida de referencia." },
    ] }],
  });
  if (!r.ok) return error(r.error, r.status);
  let bruto: unknown = null;
  try {
    bruto = JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    bruto = null;
  }
  const res = interpretarEstimacion(bruto, referencia !== "");
  return res.estimacion ? NextResponse.json({ estimacion: res.estimacion }) : error(res.error!, 422);
}
