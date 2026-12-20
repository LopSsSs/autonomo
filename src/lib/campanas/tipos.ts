/** Tipos de las tablas de campañas (supabase/migrations/0022_campanas.sql) y etiquetas para la interfaz. */

export type ModoCampana = "simulacion" | "real";
export type EstadoCampana = "borrador" | "gate" | "revision" | "en_marcha" | "pausada" | "terminada" | "detenida";
export type EstadoEnvio = "pendiente" | "enviando" | "enviado" | "simulado" | "error" | "rebote" | "baja" | "incierto" | "quitado";
export type AccionCampana = "iniciar" | "reanudar" | "aprobar" | "pausar" | "detener";
export type Clasificacion = "interesado" | "informacion" | "baja" | "automatico" | "otro";
export type EstadoRespuesta = "por_contestar" | "leida" | "contestada" | "descartada";

export type ContactoCampana = {
  id: string; empresa_id: string; email: string; nombre: string; empresa_nombre: string;
  telefono: string; telefono2: string; origen: string; limpieza: "no" | "pendiente" | "hecha"; created_at: string;
};
export type BajaCampana = { empresa_id: string; email: string; motivo: string; origen: "manual" | "respuesta" | "importacion" | "migracion"; created_at: string };
export type PlantillaCampana = { id: string; empresa_id: string; nombre: string; asunto: string; cuerpo: string; updated_at: string };
export type Campana = {
  id: string; empresa_id: string; nombre: string; plantilla_id: string | null; asunto: string; cuerpo: string;
  modo: ModoCampana; estado: EstadoCampana; motivo_pausa: string | null; horario_laboral: boolean; tope_hora: number;
  permite_reenvio: boolean; gate_aprobado_at: string | null; iniciada_at: string | null; terminada_at: string | null;
  cerrada_at?: string | null; created_at: string;
};
export type EnvioCampana = {
  id: string; campana_id: string; empresa_id: string; contacto_id: string | null; email: string; nombre: string; empresa_nombre: string;
  asunto: string; cuerpo: string; orden: number; estado: EstadoEnvio; intentos: number; codigo: string | null; error: string | null;
  tomado_at: string | null; enviado_at: string | null;
};
export type RespuestaCampana = {
  id: string; empresa_id: string; message_id: string; de_email: string; de_nombre: string; asunto: string; texto: string;
  fecha: string | null; clasificacion: Clasificacion; estado: EstadoRespuesta; propuesta: string | null;
  propuesta_estado: "pedida" | "lista" | "error" | null; propuesta_error: string | null; aprobada_texto: string | null;
  envio_programado_at: string | null; envio_tomado_at: string | null; enviada_at: string | null; envio_error: string | null; created_at: string;
  /** Si no es null, la respuesta aprobada sale a esta dirección en vez de al remitente (migración 0027). */
  responder_a?: string | null;
};
export type EjemploAprendizaje = { id: string; cliente: string; respuesta: string; activo: boolean; created_at: string };
export type EstadoTrabajador = {
  empresa_id: string; latido_at: string | null; estado: string | null; mensaje: string | null; live: boolean;
  version: string | null; siguiente_envio_at: string | null; buzon_leido_at: string | null;
};

type Tono = "ok" | "warn" | "bad" | "info" | "neutral";

export const ETIQUETA_CAMPANA: Record<EstadoCampana, { texto: string; tono: Tono }> = {
  borrador: { texto: "Borrador", tono: "neutral" },
  gate: { texto: "Enviando los 10 primeros", tono: "warn" },
  revision: { texto: "Esperando tu revisión", tono: "info" },
  en_marcha: { texto: "En marcha", tono: "ok" },
  pausada: { texto: "Pausada", tono: "warn" },
  terminada: { texto: "Terminada", tono: "neutral" },
  detenida: { texto: "Detenida", tono: "bad" },
};

export const ETIQUETA_ENVIO: Record<EstadoEnvio, { texto: string; tono: Tono }> = {
  pendiente: { texto: "En cola", tono: "neutral" },
  enviando: { texto: "Enviando…", tono: "warn" },
  enviado: { texto: "Enviado", tono: "ok" },
  simulado: { texto: "Simulado", tono: "info" },
  error: { texto: "Error", tono: "bad" },
  rebote: { texto: "Rebotado", tono: "bad" },
  baja: { texto: "Baja", tono: "bad" },
  incierto: { texto: "¿Salió? Revisar", tono: "warn" },
  quitado: { texto: "Quitado", tono: "neutral" },
};

export const ETIQUETA_CLASIFICACION: Record<Clasificacion, { texto: string; tono: Tono }> = {
  interesado: { texto: "Interesado", tono: "ok" },
  informacion: { texto: "Pide información", tono: "info" },
  baja: { texto: "Baja", tono: "bad" },
  automatico: { texto: "Automático", tono: "neutral" },
  otro: { texto: "Otro", tono: "neutral" },
};

/** Un trabajador se da por caído si no da señales en 3 minutos (late cada ~20 s). */
export function trabajadorVivo(t: Pick<EstadoTrabajador, "latido_at"> | null, ahora: Date = new Date()): boolean {
  if (!t?.latido_at) return false;
  return ahora.getTime() - new Date(t.latido_at).getTime() < 3 * 60_000;
}
