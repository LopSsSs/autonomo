/**
 * Estado VERI*FACTU visible de una factura, a partir de sus registros (vf_registros), separado del estado comercial
 * (cobrada, vencida…). Estados de la especificación: EMITIDA, PENDIENTE_ENVIO, ENVIANDO, ACEPTADA,
 * ACEPTADA_CON_ERRORES, RECHAZADA, ANULACION_PENDIENTE, ANULADA (BORRADOR = sin registros y sin emitir).
 */
export type RegistroResumen = {
  id: string;
  tipo: "alta" | "anulacion";
  seq: number;
  modo: "verifactu" | "no_verifactu";
  entorno: "produccion" | "pruebas";
  estado: "sin_envio" | "pendiente" | "enviando" | "aceptado" | "aceptado_con_errores" | "rechazado";
  codigo_error?: string | null;
  descripcion_error?: string | null;
  proximo_intento?: string | null;
  intentos?: number;
  csv?: string | null;
};

export type EstadoVf =
  | "BORRADOR"
  | "EMITIDA"
  | "PENDIENTE_ENVIO"
  | "ENVIANDO"
  | "ACEPTADA"
  | "ACEPTADA_CON_ERRORES"
  | "RECHAZADA"
  | "ANULACION_PENDIENTE"
  | "ANULACION_RECHAZADA"
  | "ANULADA";

export const ETIQUETA: Record<EstadoVf, string> = {
  BORRADOR: "Borrador",
  EMITIDA: "Emitida",
  PENDIENTE_ENVIO: "Pendiente de envío a la AEAT",
  ENVIANDO: "Enviando a la AEAT",
  ACEPTADA: "Aceptada por la AEAT",
  ACEPTADA_CON_ERRORES: "Aceptada con errores",
  RECHAZADA: "Rechazada por la AEAT",
  ANULACION_PENDIENTE: "Anulación pendiente de envío",
  ANULACION_RECHAZADA: "Anulación rechazada",
  ANULADA: "Anulada",
};

export const TONO: Record<EstadoVf, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  BORRADOR: "neutral",
  EMITIDA: "info",
  PENDIENTE_ENVIO: "warn",
  ENVIANDO: "info",
  ACEPTADA: "ok",
  ACEPTADA_CON_ERRORES: "warn",
  RECHAZADA: "bad",
  ANULACION_PENDIENTE: "warn",
  ANULACION_RECHAZADA: "bad",
  ANULADA: "neutral",
};

export function estadoVerifactu(
  registros: RegistroResumen[],
  emitida: boolean,
): { estado: EstadoVf; ultimo: RegistroResumen | null; requiereAccion: boolean } {
  if (!registros.length) return { estado: emitida ? "EMITIDA" : "BORRADOR", ultimo: null, requiereAccion: false };
  const u = [...registros].sort((a, b) => b.seq - a.seq)[0];
  let estado: EstadoVf;
  if (u.tipo === "anulacion") {
    estado =
      u.estado === "pendiente" || u.estado === "enviando"
        ? "ANULACION_PENDIENTE"
        : u.estado === "rechazado"
          ? "ANULACION_RECHAZADA"
          : "ANULADA";
  } else {
    estado =
      u.estado === "sin_envio"
        ? "EMITIDA"
        : u.estado === "pendiente"
          ? "PENDIENTE_ENVIO"
          : u.estado === "enviando"
            ? "ENVIANDO"
            : u.estado === "aceptado"
              ? "ACEPTADA"
              : u.estado === "aceptado_con_errores"
                ? "ACEPTADA_CON_ERRORES"
                : "RECHAZADA";
  }
  return { estado, ultimo: u, requiereAccion: estado === "RECHAZADA" || estado === "ANULACION_RECHAZADA" || estado === "ACEPTADA_CON_ERRORES" };
}
