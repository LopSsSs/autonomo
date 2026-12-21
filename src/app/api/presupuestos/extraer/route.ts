/**
 * POST /api/presupuestos/extraer
 * Extrae automáticamente los datos del promotor y de la obra desde el texto de un correo y/o PDFs adjuntos
 * (almacenados en Supabase Storage o enviados en base64) usando Gemini si hay GEMINI_API_KEY, o heurística local.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export type DatosExtraidosCotizador = {
  promotor: {
    nombre?: string;
    nif?: string;
    direccion?: string;
    localidad?: string;
    personaContacto?: string;
    telefono?: string;
    email?: string;
  };
  obra: {
    tipoConstruccion?: string;
    construccion?: string;
    tipoControl?: "con_oct_inicio" | "sin_control_inicio";
    direccion?: string;
    localidad?: string;
    coordenadasGps?: string;
    numViviendas?: number;
    numPlantasSobreRasante?: number;
    superficieSobreRasante?: number;
    numSotanos?: number;
    superficieBajoRasante?: number;
    sumaAsegurada?: number;
    estudioGeotecnico?: boolean;
    pendienteSuperior15?: boolean;
    materialesInnovadores?: boolean;
  };
  misionesSugeridas?: string[];
  resumen?: string;
};

type EntradaApi = {
  textoCorreo?: string;
  deNombre?: string;
  deEmail?: string;
  asunto?: string;
  rutasStorage?: string[];
  pdfsBase64?: { nombre: string; base64: string }[];
};

const PROMPT_EXTRACCION = `Eres un técnico especialista en Seguro Decenal de Daños y OCT (Organismo de Control Técnico) en España.
Analiza el correo del cliente y/o los documentos PDF adjuntos (proyectos básicos, presupuestos, memorias, fichas técnicas) y devuelve ÚNICAMENTE un objeto JSON válido (sin markdown ni texto fuera del JSON) con los datos detectados para rellenar un presupuesto de Seguro Decenal + OCT.

Omite cualquier campo que no aparezca claramente en la documentación (no inventes cifras).

Esquema JSON exacto:
{
  "promotor": {
    "nombre": "Razón social o nombre completo del promotor",
    "nif": "CIF o NIF sin espacios",
    "direccion": "Dirección fiscal",
    "localidad": "Localidad y provincia",
    "personaContacto": "Nombre de la persona de contacto",
    "telefono": "Teléfono",
    "email": "Email"
  },
  "obra": {
    "tipoConstruccion": "Uno de: OBRA NUEVA. VIVIENDAS UNIFAMILIARES | OBRA NUEVA. EDIFICIO PLURIFAMILIAR | OBRA NUEVA. VIVIENDAS ADOSADAS / PAREADAS | REHABILITACIÓN INTEGRAL | NAVES / EDIFICACIÓN TERCIARIA",
    "construccion": "Descripción breve en mayúsculas (ej. VIVIENDA UNIFAMILIAR AISLADA, EDIFICIO DE 6 VIVIENDAS)",
    "tipoControl": "con_oct_inicio (si la obra no ha empezado o pide OCT desde inicio) o sin_control_inicio (si dice que la obra ya está empezada o terminada sin OCT)",
    "direccion": "Calle / parcela de la obra",
    "localidad": "Municipio y provincia de la obra",
    "coordenadasGps": "Latitud, longitud si aparece",
    "numViviendas": 1,
    "numPlantasSobreRasante": 2,
    "superficieSobreRasante": 160,
    "numSotanos": 0,
    "superficieBajoRasante": 0,
    "sumaAsegurada": 200000,
    "estudioGeotecnico": true,
    "pendienteSuperior15": false,
    "materialesInnovadores": false
  },
  "misionesSugeridas": ["E_plus si hay piscina", "T2_T3 si pide impermeabilización", "TH si pide habitabilidad"],
  "resumen": "1-2 frases en español resumiendo qué proyecto es y qué datos se extrajeron"
}

Nota sobre sumaAsegurada: usa la valoración total de obra / PEM + honorarios / presupuesto de ejecución por contrata si aparece (en euros, número sin símbolos).`;

function extraccionLocal(texto: string, deNombre?: string, deEmail?: string): DatosExtraidosCotizador {
  const t = texto || "";
  const nif = t.match(/\b([ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]|\d{8}[A-Z])\b/i)?.[1]?.toUpperCase();
  const tel = t.match(/(?:\+34[\s-]?)?([6789]\d{2}[\s.-]?\d{3}[\s.-]?\d{3})\b/)?.[1]?.replace(/[\s.-]/g, "");
  const m2Match = t.match(/(\d{2,5}(?:[.,]\d{1,2})?)\s*m[²2]/i);
  const vivMatch = t.match(/(\d{1,3})\s*viviendas?\b/i);
  const pemMatch = t.match(/(?:pem|valoraci[oó]n|presupuesto|suma asegurada)[^\d]{0,30}(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d{5,7})\s*€?/i);
  const obraEmpezada = /\b(empezada|iniciada|terminada|acabada|sin oct)\b/i.test(t);
  const tienePiscina = /\bpiscina\b/i.test(t);

  const parseEs = (s?: string) => {
    if (!s) return undefined;
    const n = Number(s.replace(/\./g, "").replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };

  return {
    promotor: {
      ...(deNombre ? { personaContacto: deNombre, nombre: deNombre } : {}),
      ...(deEmail ? { email: deEmail } : {}),
      ...(nif ? { nif } : {}),
      ...(tel ? { telefono: tel } : {}),
    },
    obra: {
      ...(m2Match ? { superficieSobreRasante: parseEs(m2Match[1]) } : {}),
      ...(vivMatch ? { numViviendas: Number(vivMatch[1]) } : {}),
      ...(pemMatch ? { sumaAsegurada: parseEs(pemMatch[1]) } : {}),
      tipoControl: obraEmpezada ? "sin_control_inicio" : "con_oct_inicio",
    },
    misionesSugeridas: tienePiscina ? ["E_plus"] : [],
    resumen: "Datos extraídos mediante análisis local del correo (sin IA).",
  };
}

function limpiarJson(texto: string): DatosExtraidosCotizador | null {
  const bloque = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const inicio = bloque.indexOf("{");
  const fin = bloque.lastIndexOf("}");
  if (inicio === -1 || fin <= inicio) return null;
  try {
    return JSON.parse(bloque.slice(inicio, fin + 1)) as DatosExtraidosCotizador;
  } catch {
    return null;
  }
}

async function llamarGemini(
  clave: string,
  textoContexto: string,
  pdfs: { nombre: string; base64: string }[],
): Promise<DatosExtraidosCotizador | null> {
  const modelos = [
    process.env.GEMINI_OCR_MODEL?.trim() || "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
  ];
  const parts: Record<string, unknown>[] = [
    { text: `${PROMPT_EXTRACCION}\n\n--- TEXTO DEL CORREO / CONTEXTO ---\n${textoContexto || "(Sin texto de correo)"}` },
  ];
  for (const p of pdfs.slice(0, 3)) {
    parts.push({ text: `Documento adjunto: ${p.nombre}` });
    parts.push({ inline_data: { mime_type: "application/pdf", data: p.base64 } });
  }

  for (const modelo of modelos) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent?key=${encodeURIComponent(clave)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
          }),
        },
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const txt = json.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("\n") ?? "";
      const parsed = limpiarJson(txt);
      if (parsed) return parsed;
    } catch {
      // probar siguiente modelo
    }
  }
  return null;
}

export async function POST(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });

  let body: EntradaApi;
  try {
    body = (await req.json()) as EntradaApi;
  } catch {
    return NextResponse.json({ error: "JSON no válido" }, { status: 400 });
  }

  const pdfs: { nombre: string; base64: string }[] = [];

  // 1. Descargar PDFs indicados desde Supabase Storage (con RLS del usuario)
  for (const ruta of (body.rutasStorage ?? []).slice(0, 3)) {
    const { data: blob, error } = await sb.storage.from("pdfs").download(ruta);
    if (error || !blob) continue;
    const buf = Buffer.from(await blob.arrayBuffer());
    if (buf.length > 0 && buf.length <= 10 * 1024 * 1024) {
      pdfs.push({ nombre: ruta.split("/").pop() || "documento.pdf", base64: buf.toString("base64") });
    }
  }

  // 2. Añadir PDFs enviados directamente en base64
  for (const p of (body.pdfsBase64 ?? []).slice(0, 3)) {
    if (p.base64 && pdfs.length < 3) {
      pdfs.push({ nombre: p.nombre || "documento.pdf", base64: p.base64 });
    }
  }

  const textoContexto = [
    body.asunto ? `Asunto: ${body.asunto}` : null,
    body.deNombre ? `Remitente: ${body.deNombre}` : null,
    body.deEmail ? `Email: ${body.deEmail}` : null,
    body.textoCorreo ? `Mensaje:\n${body.textoCorreo}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const ia = await llamarGemini(geminiKey, textoContexto, pdfs);
    if (ia) {
      return NextResponse.json({
        motor: "gemini",
        pdfsAnalizados: pdfs.length,
        datos: ia,
      });
    }
  }

  const local = extraccionLocal(textoContexto, body.deNombre, body.deEmail);
  return NextResponse.json({
    motor: "local",
    pdfsAnalizados: pdfs.length,
    datos: local,
  });
}
