/** Acceso a datos de «Piscinas». Todo pasa por RLS; las funciones lanzan Error con mensaje en español. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PASOS_ESTANDAR } from "./checklist";
import { volumenM3 } from "./calculos";
import { esquemaObra, primerError, validarDatosPaso } from "./validacion";
import type { Estimacion, Foto, Obra, Paso } from "./tipos";

export const BUCKET = "piscinas";

type Res = { error: { message: string; code?: string } | null };
export function comprobar<T extends Res>(r: T): T {
  if (r.error) {
    const falta = r.error.code === "42P01" || r.error.code === "PGRST205" || /schema cache|does not exist/i.test(r.error.message);
    throw new Error(falta ? "Falta aplicar la migración 0034_piscinas.sql en Supabase." : r.error.message);
  }
  return r;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
/** PostgREST puede devolver los numeric como texto. */
export const normalizarObra = (o: Obra): Obra => ({
  ...o, largo: num(o.largo), ancho: num(o.ancho), profundidad: num(o.profundidad), volumen_m3: num(o.volumen_m3),
  caudal_m3h: num(o.caudal_m3h), sal_objetivo_gl: Number(o.sal_objetivo_gl ?? 4),
});

export async function listarObras(sb: SupabaseClient, empresaId: string): Promise<Obra[]> {
  const r = comprobar(await sb.from("piscina_obras").select("*").eq("empresa_id", empresaId).order("fecha", { ascending: false }).limit(1000));
  return ((r.data ?? []) as Obra[]).map(normalizarObra);
}

/** Búsqueda sin tildes ni mayúsculas en nombre y dirección, y filtro por estado. */
export function filtrarObras(obras: Obra[], texto: string, estado: string | null): Obra[] {
  const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const q = plano(texto.trim());
  return obras.filter((o) => (!estado || o.estado === estado) && (!q || plano(`${o.nombre} ${o.direccion ?? ""}`).includes(q)));
}

export async function obtenerObra(sb: SupabaseClient, empresaId: string, id: string): Promise<Obra | null> {
  const r = comprobar(await sb.from("piscina_obras").select("*").eq("empresa_id", empresaId).eq("id", id).maybeSingle());
  return r.data ? normalizarObra(r.data as Obra) : null;
}

/** Crea o actualiza una obra. El volumen se calcula siempre aquí a partir de las medidas. */
export async function guardarObra(sb: SupabaseClient, empresaId: string, form: unknown, anterior?: Obra | null): Promise<Obra> {
  const r = esquemaObra.safeParse(form);
  if (!r.success) throw new Error(primerError(r.error));
  const d = r.data;
  const mismasMedidas = !!anterior && anterior.forma === d.forma && anterior.largo === d.largo && anterior.ancho === d.ancho && anterior.profundidad === d.profundidad;
  const fila = {
    ...d,
    volumen_m3: volumenM3(d.forma, d.largo, d.ancho, d.profundidad),
    // Si se corrigen las medidas a mano, el volumen deja de ser «estimado por foto».
    volumen_origen: mismasMedidas ? anterior.volumen_origen : "medidas",
    updated_at: new Date().toISOString(),
  };
  if (anterior) {
    const u = comprobar(await sb.from("piscina_obras").update(fila).eq("id", anterior.id).eq("empresa_id", empresaId).select("*").single());
    return normalizarObra(u.data as Obra);
  }
  const i = comprobar(await sb.from("piscina_obras").insert({ ...fila, empresa_id: empresaId }).select("*").single());
  const obra = normalizarObra(i.data as Obra);
  await crearChecklist(sb, empresaId, obra.id);
  return obra;
}

export async function crearChecklist(sb: SupabaseClient, empresaId: string, obraId: string): Promise<void> {
  const filas = PASOS_ESTANDAR.map((p, i) => ({ empresa_id: empresaId, obra_id: obraId, clave: p.clave, titulo: p.titulo, orden: i, datos: {}, completado_at: null }));
  comprobar(await sb.from("piscina_pasos").upsert(filas, { onConflict: "obra_id,clave", ignoreDuplicates: true }));
}

/** Guarda la estimación por foto ya revisada por el usuario. */
export async function guardarEstimacion(sb: SupabaseClient, obra: Obra, est: Estimacion): Promise<void> {
  comprobar(await sb.from("piscina_obras").update({
    forma: est.forma, largo: est.largo, ancho: est.ancho, profundidad: est.profundidad,
    volumen_m3: volumenM3(est.forma, est.largo, est.ancho, est.profundidad),
    volumen_origen: "foto", estimacion: est, updated_at: new Date().toISOString(),
  }).eq("id", obra.id).eq("empresa_id", obra.empresa_id));
}

export async function listarPasos(sb: SupabaseClient, obraId: string): Promise<Paso[]> {
  const r = comprobar(await sb.from("piscina_pasos").select("*").eq("obra_id", obraId).order("orden").order("created_at"));
  return (r.data ?? []) as Paso[];
}

/** Marca o desmarca un paso; al marcar guarda la fecha y hora. */
export async function marcarPaso(sb: SupabaseClient, paso: Paso, hecho: boolean, crudo: Record<string, unknown> = paso.datos, ahora = new Date()): Promise<void> {
  const v = validarDatosPaso(paso.clave, crudo, hecho);
  if (v.error) throw new Error(v.error);
  const completado_at = hecho ? (paso.completado_at ?? ahora.toISOString()) : null;
  comprobar(await sb.from("piscina_pasos").update({ datos: v.datos, completado_at }).eq("id", paso.id));
}

export async function anadirPaso(sb: SupabaseClient, empresaId: string, obraId: string, titulo: string, orden: number): Promise<void> {
  const t = titulo.trim();
  if (!t) throw new Error("Escribe el nombre del paso");
  if (t.length > 200) throw new Error("El nombre del paso es demasiado largo");
  comprobar(await sb.from("piscina_pasos").insert({ empresa_id: empresaId, obra_id: obraId, titulo: t, orden, clave: null, datos: {}, completado_at: null }));
}

export async function listar<T>(sb: SupabaseClient, tabla: "piscina_equipos" | "piscina_partes" | "piscina_averias" | "piscina_fotos", obraId: string, orden: string): Promise<T[]> {
  const r = comprobar(await sb.from(tabla).select("*").eq("obra_id", obraId).order(orden, { ascending: false }));
  return (r.data ?? []) as T[];
}

export async function borrarFila(sb: SupabaseClient, tabla: string, id: string): Promise<void> {
  comprobar(await sb.from(tabla).delete().eq("id", id));
}

/* ---------- Fotos ---------- */
export async function subirImagen(sb: SupabaseClient, carpeta: string, blob: Blob): Promise<string> {
  const ruta = `${carpeta}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(ruta, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(`No se pudo subir la foto: ${error.message}`);
  return ruta;
}

export async function registrarFoto(sb: SupabaseClient, empresaId: string, obraId: string, blob: Blob, parteId: string | null = null): Promise<void> {
  const ruta = await subirImagen(sb, `${empresaId}/${obraId}`, blob);
  const r = await sb.from("piscina_fotos").insert({ empresa_id: empresaId, obra_id: obraId, parte_id: parteId, ruta });
  if (r.error) {
    await sb.storage.from(BUCKET).remove([ruta]);
    comprobar(r);
  }
}

export async function urlsFirmadas(sb: SupabaseClient, rutas: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (!rutas.length) return mapa;
  const { data } = await sb.storage.from(BUCKET).createSignedUrls(rutas, 3600);
  for (const s of data ?? []) if (s.path && s.signedUrl) mapa.set(s.path, s.signedUrl);
  return mapa;
}

async function quitarArchivos(sb: SupabaseClient, rutas: string[]) {
  if (!rutas.length) return;
  const { error } = await sb.storage.from(BUCKET).remove(rutas);
  if (error) throw new Error(`No se pudieron borrar las fotos: ${error.message}`);
}

export async function borrarFoto(sb: SupabaseClient, foto: Foto): Promise<void> {
  await quitarArchivos(sb, [foto.ruta]);
  await borrarFila(sb, "piscina_fotos", foto.id);
}

export async function borrarParte(sb: SupabaseClient, parteId: string): Promise<void> {
  const r = comprobar(await sb.from("piscina_fotos").select("ruta").eq("parte_id", parteId));
  await quitarArchivos(sb, ((r.data ?? []) as { ruta: string }[]).map((f) => f.ruta));
  comprobar(await sb.from("piscina_fotos").delete().eq("parte_id", parteId));
  await borrarFila(sb, "piscina_partes", parteId);
}

/** Borra la obra con sus archivos; el resto de filas cae en cascada en la base de datos. */
export async function borrarObra(sb: SupabaseClient, obra: Obra): Promise<void> {
  const [f, m] = await Promise.all([
    sb.from("piscina_fotos").select("ruta").eq("obra_id", obra.id),
    sb.from("piscina_mensajes").select("foto_ruta").eq("obra_id", obra.id),
  ]);
  comprobar(f);
  comprobar(m);
  await quitarArchivos(sb, [
    ...((f.data ?? []) as { ruta: string }[]).map((x) => x.ruta),
    ...((m.data ?? []) as { foto_ruta: string | null }[]).flatMap((x) => (x.foto_ruta ? [x.foto_ruta] : [])),
  ]);
  comprobar(await sb.from("piscina_obras").delete().eq("id", obra.id).eq("empresa_id", obra.empresa_id));
}
