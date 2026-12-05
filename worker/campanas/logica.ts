/**
 * Decisiones puras del trabajador de campañas (sin red ni base de datos), para poder probarlas.
 */
import { emailValido, normalizarEmail, RE_PIE_LEGAL, RE_PROHIBIDAS } from "../../src/lib/campanas/plantilla";

export type ResultadoEnvio = {
  estado: "enviado" | "simulado" | "error" | "rebote" | "pendiente" | "incierto";
  codigo: string | null;
  error: string | null;
  messageId: string | null;
  /** Motivo para pausar la campaña (null = sigue). */
  pausar: string | null;
};

type ErrorSmtp = { code?: unknown; responseCode?: unknown; command?: unknown; message?: unknown };

// Errores que ocurren ANTES de entregar el mensaje: es seguro que no salió (se puede devolver a la cola).
const ERRORES_SIN_ENVIO = new Set(["EAUTH", "EDNS", "EENVELOPE", "ETLS", "ECONNECTION"]);

function detalle(e: ErrorSmtp): string {
  return `${String(e.code ?? "")} ${String(e.responseCode ?? "")} ${String(e.message ?? "")}`.replace(/\s+/g, " ").trim().slice(0, 380);
}

/**
 * Qué hacer con un error de SMTP (misma política que «Decenal Envíos»):
 * - rechazo permanente del destinatario (5xx) → «rebote»: se consume ese contacto y la campaña sigue;
 * - error temporal del buzón del destinatario (4xx) → «error»: ese contacto falla y la campaña sigue;
 * - fallo general antes de entregar (cuenta, DNS, TLS, conexión) → vuelve a la cola y se PAUSA la campaña;
 * - fallo a mitad (tiempo de espera, socket cortado tras el DATA…) → «incierto» y se PAUSA: lo decide una persona,
 *   porque el correo pudo salir y repetirlo sería un duplicado.
 */
export function clasificarErrorSmtp(err: unknown): ResultadoEnvio {
  const e = (typeof err === "object" && err !== null ? err : { message: String(err) }) as ErrorSmtp;
  const codigoRespuesta = Number(e.responseCode);
  const base = { codigo: Number.isFinite(codigoRespuesta) && codigoRespuesta > 0 ? String(codigoRespuesta) : null, messageId: null };
  if (e.code === "EENVELOPE" && codigoRespuesta >= 500) return { ...base, estado: "rebote", error: `Destinatario rechazado: ${detalle(e)}`, pausar: null };
  if (e.code === "EENVELOPE" && codigoRespuesta >= 400) return { ...base, estado: "error", error: `Error temporal del destinatario: ${detalle(e)}`, pausar: null };
  if (ERRORES_SIN_ENVIO.has(String(e.code)) || e.command === "CONN") {
    return { ...base, estado: "pendiente", error: detalle(e), pausar: `Fallo general de envío (${String(e.code ?? "desconocido")}): campaña pausada para no quemar la lista; este contacto sigue en la cola.` };
  }
  return { ...base, estado: "incierto", error: `Resultado incierto: ${detalle(e)}`, pausar: "Un envío quedó con resultado incierto (pudo salir): revísalo en el buzón antes de reanudar." };
}

/** Última barrera antes de enviar: aunque la interfaz ya lo validó, aquí no sale nada que no cumpla el protocolo. */
export function ultimaBarrera(t: { email: string; asunto: string; cuerpo: string }): string | null {
  if (!emailValido(normalizarEmail(t.email))) return "Destinatario no válido";
  if (/\{\{|\}\}/.test(t.asunto + t.cuerpo)) return "Quedan variables {{…}} sin sustituir";
  const prohibida = `${t.asunto}\n${t.cuerpo}`.match(RE_PROHIBIDAS);
  if (prohibida) return `Contiene «${prohibida[0]}»: no se permiten precios ni palabras comerciales en el primer contacto`;
  if (!RE_PIE_LEGAL.test(t.cuerpo)) return "Falta el pie legal (responder indicando BAJA)";
  return null;
}

/** Correo enmascarado para los registros del servidor (nunca se escribe completo): «la***@ejemplo.es». */
export function enmascarar(email: string): string {
  const [local = "", dominio = ""] = normalizarEmail(email).split("@");
  return `${local.slice(0, 2)}***@${dominio}`;
}

/** Código SMTP de la respuesta del servidor («250 2.0.0 OK» → «250»). */
export function codigoDeRespuesta(respuesta: unknown): string {
  return (String(respuesta ?? "").match(/^\d{3}/) ?? ["250"])[0];
}

// «BAJA» a secas (en el asunto o como primera línea), que es justo lo que pide el pie legal de la campaña.
const RE_BAJA_EXPLICITA = /^\s*((re|rv|fw|fwd)\s*:\s*)*baja\b/i;
const RE_REBOTE_REMITENTE = /^(mailer-daemon|postmaster|mail-daemon|bounces?)\b/i;
const RE_REBOTE_ASUNTO = /mail delivery failed|undeliverable|undelivered|delivery status notification|no se (ha )?pod(ido|r[aá]) entregar|returned mail|failure notice|non remis|unzustellbar/i;

export type CorreoRecibido = { email: string; asunto: string; propio: string; texto: string; automatico: boolean; verificado: boolean };

export function esRebote(c: Pick<CorreoRecibido, "email" | "asunto">): boolean {
  return RE_REBOTE_REMITENTE.test(c.email.split("@")[0] ?? "") || RE_REBOTE_ASUNTO.test(c.asunto || "");
}

export function bajaExplicita(c: Pick<CorreoRecibido, "asunto" | "propio">): boolean {
  return RE_BAJA_EXPLICITA.test(c.asunto || "") || RE_BAJA_EXPLICITA.test(String(c.propio || "").trim().split("\n")[0] ?? "");
}

/**
 * Una baja SOLO se registra sola si es explícita («BAJA») o si la IA lo confirma con seguridad (≥ 0,7), y siempre con
 * el remitente verificado por el servidor de correo; si hay dudas se clasifica como «baja» para que lo revise una persona.
 */
export function decidirBaja(
  c: Pick<CorreoRecibido, "asunto" | "propio" | "verificado">,
  ia: { esBaja: boolean; confianza: number; fuente: string } | null,
): { registrar: boolean; posible: boolean } {
  const explicita = bajaExplicita(c);
  const segura = explicita || (ia !== null && ia.esBaja && ia.fuente === "gemini" && ia.confianza >= 0.7);
  return { registrar: segura && c.verificado, posible: segura || (ia?.esBaja ?? false) };
}

/** Asunto de la respuesta: «Re: …» del asunto del cliente (o uno neutro si el suyo no pasa el filtro). */
export function asuntoRespuesta(asunto: string, pasaFiltro: (a: string) => boolean): string {
  const base = /^\s*re\s*:/i.test(asunto) ? asunto : `Re: ${asunto || ""}`.trim();
  return pasaFiltro(base) ? base.slice(0, 200) : "Re: tu consulta";
}

/** Los ejemplos que aprende la IA no guardan teléfonos ni correos de otros clientes (podría repetirlos a otra persona). */
export function anonimizar(t: string): string {
  return String(t || "")
    .replace(/[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi, "[email]")
    .replace(/(\+?\d[\d\s.-]{7,}\d)/g, "[teléfono]");
}
