/**
 * POST /api/ocr — lectura de un ticket/factura (PDF o imagen) con la API de Claude y salida estructurada.
 * Opcional: sin ANTHROPIC_API_KEY responde 501 y el cliente usa tesseract.js en el navegador.
 * Solo usuarios con sesión. No se guarda nada en el servidor: el archivo viaja en memoria hasta la API.
 * La lógica de la llamada vive en lib/scanner/claude-ocr.ts (compartida con scripts/test-ocr.ts).
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { esTipoOcr } from "@/lib/scanner/claude-ocr";
import { elegirProveedorOcr } from "@/lib/scanner/proveedor-ocr";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(req: Request) {
  const proveedor = elegirProveedorOcr();
  if (!proveedor) {
    return NextResponse.json({ error: "Lectura con IA no configurada" }, { status: 501 });
  }

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  // Rechazar cuerpos enormes ANTES de leerlos en memoria (formData() los carga enteros).
  const largo = Number(req.headers.get("content-length"));
  if (!Number.isFinite(largo) || largo <= 0 || largo > MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "El archivo debe pesar menos de 10 MB" }, { status: 413 });
  }

  // Límite de uso por usuario (8/min, 150/día) y solo para miembros de alguna empresa: protege el coste de la API.
  const { data: uso, error: errorUso } = await sb.rpc("ocr_registrar_uso");
  if (errorUso) return NextResponse.json({ error: "Lectura con IA no disponible" }, { status: 503 });
  if (uso === "sin_empresa") return NextResponse.json({ error: "Crea o únete a una empresa para usar la lectura con IA" }, { status: 403 });
  if (uso === "limite_minuto" || uso === "limite_dia") {
    return NextResponse.json(
      { error: uso === "limite_dia" ? "Has alcanzado el límite diario de lecturas con IA" : "Demasiadas lecturas seguidas: espera un minuto" },
      { status: 429, headers: { "Retry-After": uso === "limite_dia" ? "3600" : "60" } },
    );
  }
  if (uso !== "ok") return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  let archivo: File | null = null;
  try {
    const f = (await req.formData()).get("file");
    archivo = f instanceof File ? f : null;
  } catch {
    return NextResponse.json({ error: "Petición no válida" }, { status: 400 });
  }
  if (!archivo) return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });
  if (archivo.size === 0 || archivo.size > MAX_BYTES) {
    return NextResponse.json({ error: "El archivo debe pesar menos de 10 MB" }, { status: 413 });
  }
  if (!esTipoOcr(archivo.type)) return NextResponse.json({ error: "Formato no admitido" }, { status: 415 });

  const r = await proveedor.extraer({
    clave: proveedor.clave,
    datos: new Uint8Array(await archivo.arrayBuffer()),
    tipo: archivo.type,
    modelo: proveedor.modelo,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ confianza: r.confianza, modelo: r.modelo, estructurado: r.estructurado });
}
