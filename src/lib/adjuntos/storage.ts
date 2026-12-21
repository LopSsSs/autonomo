import type { SupabaseClient } from "@supabase/supabase-js";
import { nombreArchivoSeguro } from "@/lib/utils";

export type ArchivoAdjunto = {
  nombre: string;
  ruta: string;
  tamano: number;
  url: string | null;
  creadoAt: string | null;
};

const BUCKET = "pdfs";

export function carpetaRespuesta(empresaId: string, respuestaId: string): string {
  return `${empresaId}/respuestas/${respuestaId}`;
}

export function carpetaCliente(empresaId: string, terceroId: string): string {
  return `${empresaId}/clientes/${terceroId}`;
}

async function listarCarpeta(sb: SupabaseClient, carpeta: string): Promise<ArchivoAdjunto[]> {
  const { data, error } = await sb.storage.from(BUCKET).list(carpeta, {
    limit: 50,
    sortBy: { column: "created_at", order: "desc" },
  });
  if (error || !data?.length) return [];

  const archivos = data.filter((f) => f.name && !f.name.endsWith("/") && f.name !== ".emptyFolderPlaceholder");
  if (!archivos.length) return [];

  const rutas = archivos.map((f) => `${carpeta}/${f.name}`);
  const { data: firmadas } = await sb.storage.from(BUCKET).createSignedUrls(rutas, 3600);
  const urlPorRuta = new Map<string, string>();
  for (const s of firmadas ?? []) {
    if (s.path && s.signedUrl) urlPorRuta.set(s.path, s.signedUrl);
  }

  return archivos.map((f) => {
    const ruta = `${carpeta}/${f.name}`;
    const meta = (f.metadata ?? {}) as { size?: number };
    return {
      nombre: f.name,
      ruta,
      tamano: Number(meta.size ?? 0),
      url: urlPorRuta.get(ruta) ?? null,
      creadoAt: f.created_at ?? null,
    };
  });
}

export async function listarAdjuntosRespuesta(
  sb: SupabaseClient,
  empresaId: string,
  respuestaId: string,
): Promise<ArchivoAdjunto[]> {
  return listarCarpeta(sb, carpetaRespuesta(empresaId, respuestaId));
}

export async function listarAdjuntosCliente(
  sb: SupabaseClient,
  empresaId: string,
  terceroId: string,
): Promise<ArchivoAdjunto[]> {
  return listarCarpeta(sb, carpetaCliente(empresaId, terceroId));
}

export async function subirPdfACarpeta(
  sb: SupabaseClient,
  carpeta: string,
  archivo: File,
): Promise<string> {
  const limpio = nombreArchivoSeguro(archivo.name || "documento.pdf");
  const nombreFinal = limpio.toLowerCase().endsWith(".pdf") ? limpio : `${limpio}.pdf`;
  const ruta = `${carpeta}/${nombreFinal}`;
  const { error } = await sb.storage.from(BUCKET).upload(ruta, archivo, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return ruta;
}

export async function copiarAdjuntosRespuestaACliente(
  sb: SupabaseClient,
  empresaId: string,
  respuestaId: string,
  terceroId: string,
): Promise<number> {
  const origen = await listarAdjuntosRespuesta(sb, empresaId, respuestaId);
  if (!origen.length) return 0;
  const destinoBase = carpetaCliente(empresaId, terceroId);
  let copiados = 0;
  for (const a of origen) {
    const destino = `${destinoBase}/${a.nombre}`;
    const { error } = await sb.storage.from(BUCKET).copy(a.ruta, destino);
    if (!error) {
      copiados += 1;
    } else if (/already exists|duplicate/i.test(error.message)) {
      copiados += 1;
    } else {
      // Fallback: descargar y subir con upsert
      const { data: blob } = await sb.storage.from(BUCKET).download(a.ruta);
      if (blob) {
        const { error: e2 } = await sb.storage.from(BUCKET).upload(destino, blob, {
          contentType: "application/pdf",
          upsert: true,
        });
        if (!e2) copiados += 1;
      }
    }
  }
  return copiados;
}

export async function borrarAdjuntoStorage(sb: SupabaseClient, ruta: string): Promise<void> {
  const { error } = await sb.storage.from(BUCKET).remove([ruta]);
  if (error) throw new Error(error.message);
}
