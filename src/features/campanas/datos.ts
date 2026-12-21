"use client";
/**
 * Acceso a Supabase (siempre con RLS del usuario), lectura de Excel/CSV y utilidades de formato
 * para la pestaña Campañas. Ninguna clave ni ruta API nueva.
 */
import type { Tone } from "@/components/glass";
import { errMsg, traerTodo } from "@/features/panel/comun";
import { leerCsv } from "@/lib/campanas/importar";
import { emailValido, normalizarEmail, TAMANO_GATE } from "@/lib/campanas/plantilla";
import type {
  AccionCampana,
  BajaCampana,
  Campana,
  ContactoCampana,
  EjemploAprendizaje,
  EnvioCampana,
  EstadoCampana,
  EstadoRespuesta,
  EstadoTrabajador,
  PlantillaCampana,
  RespuestaCampana,
} from "@/lib/campanas/tipos";
import type { createClient } from "@/lib/supabase/client";

export type ClienteSb = ReturnType<typeof createClient>;

/** Amplía RespuestaCampana con `envio_tomado_at` (presente en 0022_campanas.sql, ausente en tipos.ts). */
export type RespuestaConToma = RespuestaCampana & {
  envio_tomado_at: string | null;
};

export type ResumenEnvios = {
  total: number;
  hechos: number;
  enviados: number;
  simulados: number;
  pendientes: number;
  enviando: number;
  errores: number;
  bajas: number;
  inciertos: number;
  quitados: number;
  gateHechos: number;
};

export const LOTE_INSERCION = 500;
export const TAMANO_PAGINA_CONTACTOS = 200;
export const PIE_LEGAL_EJEMPLO = "Si no desea recibir más correos, responda indicando BAJA.";

export const ETIQUETA_ESTADO_RESPUESTA: Record<EstadoRespuesta, { texto: string; tono: Tone }> = {
  por_contestar: { texto: "Por contestar", tono: "warn" },
  leida: { texto: "Leída", tono: "info" },
  contestada: { texto: "Contestada", tono: "ok" },
  descartada: { texto: "Descartada", tono: "neutral" },
};

export const ETIQUETA_ORIGEN_BAJA: Record<BajaCampana["origen"], string> = {
  manual: "Manual",
  respuesta: "Respuesta",
  importacion: "Importación",
  migracion: "Migración",
};

const TZ_MADRID = "Europe/Madrid";

/** Divide una lista en lotes de tamaño fijo (500 por defecto para inserciones en Supabase). */
export function dividirEnLotes<T>(elementos: readonly T[], tamano: number = LOTE_INSERCION): T[][] {
  const lotes: T[][] = [];
  const paso = Math.max(1, tamano);
  for (let i = 0; i < elementos.length; i += paso) {
    lotes.push(elementos.slice(i, i + paso));
  }
  return lotes;
}

function partesMadrid(fecha: Date): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ_MADRID,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(fecha);
  const num = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? "0");
  return {
    year: num("year"),
    month: num("month"),
    day: num("day"),
    hour: num("hour"),
    minute: num("minute"),
    second: num("second"),
  };
}

/** Instante UTC (ISO) correspondiente a las 00:00:00 de hoy en Europe/Madrid (respeta CET/CEST). */
export function inicioDiaMadridISO(ahora: Date = new Date()): string {
  const p = partesMadrid(ahora);
  const utcBase = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0);
  const prueba = new Date(utcBase);
  const enMadrid = partesMadrid(prueba);
  const comoUtc = Date.UTC(enMadrid.year, enMadrid.month - 1, enMadrid.day, enMadrid.hour, enMadrid.minute, enMadrid.second);
  const desfaseMs = comoUtc - utcBase;
  return new Date(utcBase - desfaseMs).toISOString();
}

export function claveDiaMadrid(fecha: Date): string {
  const p = partesMadrid(fecha);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function esHoyMadrid(iso: string | null | undefined, ahora: Date = new Date()): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return claveDiaMadrid(d) === claveDiaMadrid(ahora);
}

export function horaMadrid(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: TZ_MADRID,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export function fechaHoraMadrid(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: TZ_MADRID,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export function tiempoRelativo(iso: string | null | undefined, ahora: Date = new Date()): string {
  if (!iso) return "nunca";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const seg = Math.round((ahora.getTime() - d.getTime()) / 1000);
  if (seg < 0) return "en unos instantes";
  if (seg < 45) return `hace ${seg} s`;
  const min = Math.round(seg / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const dias = Math.round(h / 24);
  return dias === 1 ? "ayer" : `hace ${dias} días`;
}

export function cuentaAtras(iso: string | null | undefined, ahora: Date = new Date()): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const seg = Math.ceil((d.getTime() - ahora.getTime()) / 1000);
  if (seg <= 0) return "inminente";
  if (seg < 60) return `${seg} s`;
  const min = Math.floor(seg / 60);
  const resto = seg % 60;
  if (min < 60) return resto > 0 ? `${min} min ${resto} s` : `${min} min`;
  const h = Math.floor(min / 60);
  const minResto = min % 60;
  return minResto > 0 ? `${h} h ${minResto} min` : `${h} h`;
}

export function esBajaOAutomatica(r: Pick<RespuestaCampana, "clasificacion">): boolean {
  return r.clasificacion === "baja" || r.clasificacion === "automatico";
}

/** Pendiente = nadie lo ha abierto todavía (ni en la app ni en Outlook). Lo leído en Outlook pasa a «Leídas». */
export function esPorContestar(r: Pick<RespuestaCampana, "estado" | "clasificacion">): boolean {
  return r.estado === "por_contestar" && !esBajaOAutomatica(r);
}

/** Leída en el programa de correo pero aún no marcada como contestada: se conserva para revisarla. */
export function esLeida(r: Pick<RespuestaCampana, "estado" | "clasificacion">): boolean {
  return r.estado === "leida" && !esBajaOAutomatica(r);
}

export function esContestada(r: Pick<RespuestaCampana, "estado" | "clasificacion">): boolean {
  return r.estado === "contestada" && !esBajaOAutomatica(r);
}

export function ordenarEnviosVisibles(filas: readonly EnvioCampana[]): EnvioCampana[] {
  const prioridad = (e: EnvioCampana): number => {
    if (e.estado === "incierto") return 0;
    if (e.estado === "enviando") return 1;
    if (e.tomado_at) return 2;
    return 3;
  };
  return [...filas].sort((a, b) => {
    const pa = prioridad(a);
    const pb = prioridad(b);
    if (pa !== pb) return pa - pb;
    if (pa === 2) {
      const ta = a.tomado_at ? Date.parse(a.tomado_at) : 0;
      const tb = b.tomado_at ? Date.parse(b.tomado_at) : 0;
      if (ta !== tb) return tb - ta;
    }
    return a.orden - b.orden;
  });
}

function esDuplicadoPg(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return "code" in error && (error as { code?: unknown }).code === "23505";
}

/* ----------------------------------------------------- Lectura de Excel / CSV ----------------------------------------------------- */

function extraerTextoCelda(celda: { readonly text: string; value?: unknown }): string {
  try {
    return String(celda.text ?? "").trim();
  } catch {
    return String(celda.value ?? "").trim();
  }
}

/** Lee un archivo .xlsx (ExcelJS cargado bajo demanda) o .csv (`leerCsv`) y devuelve una matriz de texto. */
export async function leerArchivoContactos(archivo: File): Promise<string[][]> {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith(".csv")) {
    const texto = await archivo.text();
    return leerCsv(texto);
  }
  if (nombre.endsWith(".xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const arrayBuffer = await archivo.arrayBuffer();
    await wb.xlsx.load(arrayBuffer);
    const hoja = wb.worksheets[0];
    if (!hoja) return [];
    const filas: string[][] = [];
    hoja.eachRow({ includeEmpty: false }, (row) => {
      const celdas: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        if (colNumber >= 1) {
          celdas[colNumber - 1] = extraerTextoCelda(cell);
        }
      });
      for (let i = 0; i < celdas.length; i++) {
        if (celdas[i] === undefined) celdas[i] = "";
      }
      if (celdas.some((c) => c !== "")) {
        filas.push(celdas);
      }
    });
    return filas;
  }
  throw new Error("Formato no compatible. Sube un archivo .xlsx o .csv.");
}

/* ----------------------------------------------------- Consultas Supabase ----------------------------------------------------- */

const COLS_CONTACTO = "id,empresa_id,email,nombre,empresa_nombre,telefono,telefono2,origen,limpieza,created_at";
const COLS_ENVIO = "id,campana_id,empresa_id,contacto_id,email,nombre,empresa_nombre,asunto,cuerpo,orden,estado,intentos,codigo,error,tomado_at,enviado_at";
const COLS_RESPUESTA = "id,empresa_id,message_id,de_email,de_nombre,asunto,texto,fecha,clasificacion,estado,propuesta,propuesta_estado,propuesta_error,aprobada_texto,envio_programado_at,envio_tomado_at,enviada_at,envio_error,responder_a,created_at";

export async function cargarCampanas(sb: ClienteSb, empresaId: string): Promise<Campana[]> {
  const { data, error } = await sb
    .from("campanas")
    .select("*")
    .eq("empresa_id", empresaId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(errMsg(error));
  return (data as Campana[] | null) ?? [];
}

export async function cargarPlantillas(sb: ClienteSb, empresaId: string): Promise<PlantillaCampana[]> {
  const { data, error } = await sb
    .from("campana_plantillas")
    .select("id,empresa_id,nombre,asunto,cuerpo,updated_at")
    .eq("empresa_id", empresaId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(errMsg(error));
  return (data as PlantillaCampana[] | null) ?? [];
}

export async function cargarContactos(sb: ClienteSb, empresaId: string): Promise<ContactoCampana[]> {
  return traerTodo<ContactoCampana>((desde, hasta) =>
    sb
      .from("campana_contactos")
      .select(COLS_CONTACTO)
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, hasta),
  );
}

export async function cargarBajas(sb: ClienteSb, empresaId: string): Promise<BajaCampana[]> {
  return traerTodo<BajaCampana>((desde, hasta) =>
    sb
      .from("campana_bajas")
      .select("empresa_id,email,motivo,origen,created_at")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false })
      .range(desde, hasta),
  );
}

export async function cargarRespuestas(sb: ClienteSb, empresaId: string): Promise<RespuestaConToma[]> {
  const filas = await traerTodo<RespuestaConToma>((desde, hasta) =>
    sb
      .from("campana_respuestas")
      .select(COLS_RESPUESTA)
      .eq("empresa_id", empresaId)
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .range(desde, hasta),
  );
  return [...filas].sort((a, b) => {
    const fa = Date.parse(a.fecha ?? a.created_at) || 0;
    const fb = Date.parse(b.fecha ?? b.created_at) || 0;
    return fb - fa;
  });
}

export async function cargarAprendizaje(sb: ClienteSb, empresaId: string): Promise<EjemploAprendizaje[]> {
  return traerTodo<EjemploAprendizaje>((desde, hasta) =>
    sb
      .from("campana_aprendizaje")
      .select("id,cliente,respuesta,activo,created_at")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false })
      .range(desde, hasta),
  );
}

export async function cargarTrabajador(sb: ClienteSb, empresaId: string): Promise<EstadoTrabajador | null> {
  const { data, error } = await sb
    .from("camp_trabajador")
    .select("empresa_id,latido_at,estado,mensaje,live,version,siguiente_envio_at,buzon_leido_at")
    .eq("empresa_id", empresaId)
    .maybeSingle();
  if (error) throw new Error(errMsg(error));
  return (data as EstadoTrabajador | null) ?? null;
}

export async function cargarYaEnviados(sb: ClienteSb, empresaId: string): Promise<Set<string>> {
  const { data, error } = await sb.rpc("camp_ya_enviados", { p_empresa: empresaId });
  if (error) throw new Error(errMsg(error));
  const lista = Array.isArray(data) ? data : [];
  const res = new Set<string>();
  for (const item of lista) {
    if (typeof item === "string") {
      const limpio = normalizarEmail(item);
      if (limpio) res.add(limpio);
    } else if (item && typeof item === "object" && "email" in item) {
      const limpio = normalizarEmail((item as { email?: unknown }).email);
      if (limpio) res.add(limpio);
    }
  }
  return res;
}

export async function cargarEnviadosHoy(sb: ClienteSb, empresaId: string): Promise<number> {
  const desde = inicioDiaMadridISO();
  const { count, error } = await sb
    .from("campana_envios")
    .select("id", { count: "exact", head: true })
    .eq("empresa_id", empresaId)
    .in("estado", ["enviado", "simulado"])
    .gte("enviado_at", desde);
  if (error) throw new Error(errMsg(error));
  return count ?? 0;
}

async function contarEnviosEstado(
  sb: ClienteSb,
  campanaId: string,
  estados: readonly string[] | null,
): Promise<number> {
  let q = sb.from("campana_envios").select("id", { count: "exact", head: true }).eq("campana_id", campanaId);
  if (estados && estados.length === 1) {
    const primero = estados[0];
    if (primero) q = q.eq("estado", primero);
  } else if (estados && estados.length > 1) {
    q = q.in("estado", [...estados]);
  }
  const { count, error } = await q;
  if (error) throw new Error(errMsg(error));
  return count ?? 0;
}

/** Carga los contadores exactos y los últimos 50 envíos (incluyendo siempre todos los «incierto»). */
export async function cargarDetalleCampana(
  sb: ClienteSb,
  campanaId: string,
): Promise<{ envios: EnvioCampana[]; resumen: ResumenEnvios }> {
  const [
    total,
    enviados,
    simulados,
    pendientes,
    enviando,
    errores,
    bajas,
    inciertos,
    quitados,
    resInciertos,
    resTomados,
  ] = await Promise.all([
    contarEnviosEstado(sb, campanaId, null),
    contarEnviosEstado(sb, campanaId, ["enviado"]),
    contarEnviosEstado(sb, campanaId, ["simulado"]),
    contarEnviosEstado(sb, campanaId, ["pendiente"]),
    contarEnviosEstado(sb, campanaId, ["enviando"]),
    contarEnviosEstado(sb, campanaId, ["error", "rebote"]),
    contarEnviosEstado(sb, campanaId, ["baja"]),
    contarEnviosEstado(sb, campanaId, ["incierto"]),
    contarEnviosEstado(sb, campanaId, ["quitado"]),
    sb.from("campana_envios").select(COLS_ENVIO).eq("campana_id", campanaId).eq("estado", "incierto").order("orden", { ascending: true }),
    sb.from("campana_envios").select(COLS_ENVIO).eq("campana_id", campanaId).not("tomado_at", "is", null).order("tomado_at", { ascending: false }).limit(50),
  ]);

  if (resInciertos.error) throw new Error(errMsg(resInciertos.error));
  if (resTomados.error) throw new Error(errMsg(resTomados.error));

  const mapa = new Map<string, EnvioCampana>();
  for (const fila of (resInciertos.data as EnvioCampana[] | null) ?? []) mapa.set(fila.id, fila);
  for (const fila of (resTomados.data as EnvioCampana[] | null) ?? []) {
    if (!mapa.has(fila.id)) mapa.set(fila.id, fila);
  }

  const faltan = Math.max(0, 50 - mapa.size);
  if (faltan > 0) {
    const resCola = await sb
      .from("campana_envios")
      .select(COLS_ENVIO)
      .eq("campana_id", campanaId)
      .is("tomado_at", null)
      .order("orden", { ascending: true })
      .limit(faltan);
    if (resCola.error) throw new Error(errMsg(resCola.error));
    for (const fila of (resCola.data as EnvioCampana[] | null) ?? []) {
      if (!mapa.has(fila.id)) mapa.set(fila.id, fila);
    }
  }

  const ordenados = ordenarEnviosVisibles([...mapa.values()]);
  const numInciertos = ordenados.filter((e) => e.estado === "incierto").length;
  const limite = Math.max(50, numInciertos);
  const envios = ordenados.slice(0, limite);

  const gateHechos = enviados + simulados + errores + inciertos;
  const hechos = Math.max(0, total - pendientes - enviando);

  return {
    envios,
    resumen: { total, hechos, enviados, simulados, pendientes, enviando, errores, bajas, inciertos, quitados, gateHechos },
  };
}

export type ContadoresTabs = {
  contactos: number;
  bajas: number;
  respuestasTotal: number;
  respuestasPorContestar: number;
  campanasCerradas: number;
};

const CLAVE_CERRADAS_LOCAL = (empresaId: string) => `autonomo:campanas-cerradas:${empresaId}`;
/** Marca persistida en `motivo_pausa` cuando aún no se ha aplicado la migración 0031 (`cerrada_at`). */
export const MARCA_CERRADA = "__CERRADA__";

/** IDs cerrados en localStorage como respaldo mientras no se aplique la migración 0031 (cerrada_at). */
export function leerCerradasLocales(empresaId: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(CLAVE_CERRADAS_LOCAL(empresaId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function guardarCerradaLocal(empresaId: string, campanaId: string): void {
  if (typeof window === "undefined") return;
  try {
    const actuales = leerCerradasLocales(empresaId);
    actuales.add(campanaId);
    window.localStorage.setItem(CLAVE_CERRADAS_LOCAL(empresaId), JSON.stringify([...actuales]));
  } catch {
    // Sin almacenamiento local disponible: ignorar silenciosamente.
  }
}

export function quitarCerradaLocal(empresaId: string, campanaId: string): void {
  if (typeof window === "undefined") return;
  try {
    const actuales = leerCerradasLocales(empresaId);
    if (!actuales.delete(campanaId)) return;
    window.localStorage.setItem(CLAVE_CERRADAS_LOCAL(empresaId), JSON.stringify([...actuales]));
  } catch {
    // Sin almacenamiento local disponible: ignorar silenciosamente.
  }
}

export function esCampanaCerrada(
  c: Pick<Campana, "id" | "cerrada_at" | "motivo_pausa">,
  locales?: ReadonlySet<string>,
): boolean {
  return Boolean(c.cerrada_at) || c.motivo_pausa === MARCA_CERRADA || Boolean(locales?.has(c.id));
}

function esFaltaColumnaCerrada(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  const msg = "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  return code === "42703" || code === "PGRST204" || msg.includes("cerrada_at");
}

export async function cargarContadores(sb: ClienteSb, empresaId: string): Promise<ContadoresTabs> {
  const [resContactos, resBajas, resRespuestas, campanas] = await Promise.all([
    sb.from("campana_contactos").select("id", { count: "exact", head: true }).eq("empresa_id", empresaId),
    sb.from("campana_bajas").select("email", { count: "exact", head: true }).eq("empresa_id", empresaId),
    traerTodo<{ estado: EstadoRespuesta; clasificacion: RespuestaCampana["clasificacion"] }>((desde, hasta) =>
      sb.from("campana_respuestas").select("estado,clasificacion").eq("empresa_id", empresaId).range(desde, hasta),
    ),
    cargarCampanas(sb, empresaId),
  ]);
  if (resContactos.error) throw new Error(errMsg(resContactos.error));
  if (resBajas.error) throw new Error(errMsg(resBajas.error));
  const respuestasPorContestar = resRespuestas.filter(esPorContestar).length;
  const locales = leerCerradasLocales(empresaId);
  const campanasCerradas = campanas.filter((c) => esCampanaCerrada(c, locales)).length;
  return {
    contactos: resContactos.count ?? 0,
    bajas: resBajas.count ?? 0,
    respuestasTotal: resRespuestas.length,
    respuestasPorContestar,
    campanasCerradas,
  };
}

/* ----------------------------------------------------- Mutaciones compartidas ----------------------------------------------------- */

export async function ejecutarAccionCampana(sb: ClienteSb, campanaId: string, accion: AccionCampana): Promise<EstadoCampana> {
  const { data, error } = await sb.rpc("camp_accion", { p_campana: campanaId, p_accion: accion });
  if (error) throw new Error(errMsg(error));
  return String(data) as EstadoCampana;
}

/**
 * Reanuda una campaña detenida: devuelve a «pendiente» los envíos quitados al pararla (sin tocar los descartados
 * por ya haber recibido envío real) y reactiva la campaña en el estado correcto (gate, revision o en_marcha).
 */
export async function reanudarCampanaDetenida(
  sb: ClienteSb,
  empresaId: string,
  campana: Pick<Campana, "id" | "gate_aprobado_at" | "iniciada_at">,
  gateHechos: number,
): Promise<EstadoCampana> {
  const resRpc = await sb.rpc("camp_accion", { p_campana: campana.id, p_accion: "reanudar" });
  if (!resRpc.error) {
    return String(resRpc.data) as EstadoCampana;
  }

  // Respaldo directo por RLS mientras no se aplique la migración 0032 en Supabase.
  const { error: errEnvios } = await sb
    .from("campana_envios")
    .update({ estado: "pendiente" })
    .eq("campana_id", campana.id)
    .eq("empresa_id", empresaId)
    .eq("estado", "quitado")
    .is("error", null)
    .is("tomado_at", null);
  if (errEnvios) throw new Error(errMsg(errEnvios));

  const nuevoEstado: EstadoCampana = campana.gate_aprobado_at
    ? "en_marcha"
    : gateHechos >= TAMANO_GATE
      ? "revision"
      : "gate";

  const { error: errCamp } = await sb
    .from("campanas")
    .update({
      estado: nuevoEstado,
      motivo_pausa: null,
      terminada_at: null,
      iniciada_at: campana.iniciada_at ?? new Date().toISOString(),
    })
    .eq("id", campana.id)
    .eq("empresa_id", empresaId);
  if (errCamp) throw new Error(errMsg(errCamp));

  return nuevoEstado;
}

/** Cierra una campaña para moverla a «Campañas cerradas» sin borrar su historial. Si aún estaba activa, la detiene antes. */
export async function cerrarCampana(
  sb: ClienteSb,
  empresaId: string,
  campana: Pick<Campana, "id" | "estado">,
): Promise<{ enBd: boolean; cerradaAt: string }> {
  if (campana.estado !== "terminada" && campana.estado !== "detenida") {
    await ejecutarAccionCampana(sb, campana.id, "detener");
  }
  const cerradaAt = new Date().toISOString();
  const { error } = await sb
    .from("campanas")
    .update({ cerrada_at: cerradaAt, motivo_pausa: MARCA_CERRADA })
    .eq("id", campana.id)
    .eq("empresa_id", empresaId);
  if (error) {
    if (esFaltaColumnaCerrada(error)) {
      const { error: errMarca } = await sb
        .from("campanas")
        .update({ motivo_pausa: MARCA_CERRADA })
        .eq("id", campana.id)
        .eq("empresa_id", empresaId);
      guardarCerradaLocal(empresaId, campana.id);
      if (errMarca) throw new Error(errMsg(errMarca));
      return { enBd: true, cerradaAt };
    }
    throw new Error(errMsg(error));
  }
  return { enBd: true, cerradaAt };
}

/** Restaura una campaña cerrada para devolverla a «Campaña activa». */
export async function restaurarCampana(
  sb: ClienteSb,
  empresaId: string,
  campanaId: string,
): Promise<{ enBd: boolean }> {
  quitarCerradaLocal(empresaId, campanaId);
  const { error } = await sb
    .from("campanas")
    .update({ cerrada_at: null, motivo_pausa: null })
    .eq("id", campanaId)
    .eq("empresa_id", empresaId);
  if (error) {
    if (esFaltaColumnaCerrada(error)) {
      const { error: errMarca } = await sb
        .from("campanas")
        .update({ motivo_pausa: null })
        .eq("id", campanaId)
        .eq("empresa_id", empresaId);
      if (errMarca) throw new Error(errMsg(errMarca));
      return { enBd: true };
    }
    throw new Error(errMsg(error));
  }
  return { enBd: true };
}

/** Marca un conjunto concreto de contactos como «limpieza = pendiente» si todavía están en «no». */
export async function marcarLimpiezaPendiente(
  sb: ClienteSb,
  empresaId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  for (const lote of dividirEnLotes(ids, 200)) {
    const { error } = await sb
      .from("campana_contactos")
      .update({ limpieza: "pendiente" })
      .eq("empresa_id", empresaId)
      .eq("limpieza", "no")
      .in("id", lote);
    if (error) throw new Error(errMsg(error));
  }
}

/** Carga una lista concreta de contactos por ID (por lotes, para comprobar el estado de limpieza con IA). */
export async function cargarContactosPorIds(
  sb: ClienteSb,
  empresaId: string,
  ids: readonly string[],
): Promise<ContactoCampana[]> {
  if (ids.length === 0) return [];
  const acum: ContactoCampana[] = [];
  for (const lote of dividirEnLotes(ids, 200)) {
    const { data, error } = await sb
      .from("campana_contactos")
      .select(COLS_CONTACTO)
      .eq("empresa_id", empresaId)
      .in("id", lote);
    if (error) throw new Error(errMsg(error));
    if (data) acum.push(...(data as ContactoCampana[]));
  }
  return acum;
}

export async function registrarBajaManual(
  sb: ClienteSb,
  empresaId: string,
  correo: string,
  motivo: string,
): Promise<{ yaEstaba: boolean; email: string }> {
  const email = normalizarEmail(correo);
  if (!emailValido(email)) {
    throw new Error("El correo electrónico no tiene un formato válido.");
  }
  const { data: existente, error: errBus } = await sb
    .from("campana_bajas")
    .select("email")
    .eq("empresa_id", empresaId)
    .eq("email", email)
    .maybeSingle();
  if (errBus) throw new Error(errMsg(errBus));
  if (existente) return { yaEstaba: true, email };

  const { error } = await sb.from("campana_bajas").insert({
    empresa_id: empresaId,
    email,
    motivo: motivo.trim().slice(0, 300),
    origen: "manual",
  });
  if (error) {
    if (esDuplicadoPg(error)) return { yaEstaba: true, email };
    throw new Error(errMsg(error));
  }
  return { yaEstaba: false, email };
}
