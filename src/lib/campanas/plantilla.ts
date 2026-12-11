/**
 * Campañas: plantillas, saludo y validadores. Portado tal cual de «Decenal Envíos» (envio-seguro.js), probado en
 * producción. Lo usan la interfaz (vista previa y creación de la cola) y el trabajador (última barrera antes de enviar).
 */

export const PAUSA_MIN_MS = 12_000;
export const PAUSA_MAX_MS = 18_000;
export const TAMANO_GATE = 10;

// Palabras vetadas en un primer contacto en frío (protocolo de la campaña).
export const RE_PROHIBIDAS = /€|\b(precios?|ofertas?|descuentos?|tarifas?|gratis|gratuit[oa]s?)\b|sin\s+compromiso/i;
const RE_HTML = /<\s*\/?\s*[a-z!][^>]*>/i;
const RE_MARKDOWN = /\*\*[^*]+\*\*|__[^_]+__/;
const RE_VARIABLE = /\{\{\s*([^}]*?)\s*\}\}/g;
const VARIABLES_PERMITIDAS = new Set(["nombre", "empresa"]);
const RE_EMAIL = /^[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}$/i;
export const RE_PIE_LEGAL = /indicando\s+BAJA/i;

export type Plantilla = { asunto: string; cuerpo: string };
export type ContactoPlantilla = { nombre?: string | null; empresa?: string | null };

export function normalizarEmail(valor: unknown): string {
  return String(valor ?? "").trim().toLowerCase().replace(/^mailto:/, "");
}

export function emailValido(email: string): boolean {
  return email.length <= 254 && RE_EMAIL.test(email);
}

/** Direcciones de correo que aparecen en un texto (sin repetir), sin contar las de `excluir`. Sirve para «escribe a otra dirección». */
export function extraerCorreos(texto: string | null | undefined, excluir: readonly string[] = []): string[] {
  const fuera = new Set(excluir.map(normalizarEmail));
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const m of String(texto || "").matchAll(/[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi)) {
    const e = normalizarEmail(m[0].replace(/[.\-_]+$/, ""));
    if (!emailValido(e) || fuera.has(e) || vistos.has(e)) continue;
    vistos.add(e);
    salida.push(e);
  }
  return salida;
}

export function contarPalabras(texto: string | null | undefined): number {
  return String(texto || "").split(/\s+/).filter((p) => /[\p{L}\p{N}]/u.test(p)).length;
}

/** El pie legal es el párrafo que pide responder BAJA; se excluye del recuento de palabras. */
export function cuerpoSinPie(cuerpo: string): string {
  return String(cuerpo || "").split(/\n\s*\n/).filter((p) => !RE_PIE_LEGAL.test(p)).join("\n\n");
}

/** Pausa aleatoria entre envíos (12-18 s). `aleatorio` en [0, 1) para poder probarlo. */
export function pausaAleatoriaMs(aleatorio: number = Math.random()): number {
  return PAUSA_MIN_MS + Math.floor(aleatorio * (PAUSA_MAX_MS - PAUSA_MIN_MS + 1));
}

/** Texto con el problema, o null si la plantilla es válida. */
export function validarPlantilla({ asunto, cuerpo }: Plantilla): string | null {
  const texto = `${asunto}\n${cuerpo}`;
  const prohibida = texto.match(RE_PROHIBIDAS);
  if (prohibida) return `Contiene «${prohibida[0]}»: no se permiten precios ni palabras comerciales en el primer contacto.`;
  if (RE_HTML.test(texto)) return "Contiene etiquetas HTML: el correo debe ser texto plano.";
  if (RE_MARKDOWN.test(texto)) return "Contiene negritas (** o __): el correo debe ser texto plano.";
  for (const m of texto.matchAll(RE_VARIABLE)) {
    const nombre = m[1] ?? "";
    if (!VARIABLES_PERMITIDAS.has(nombre.toLowerCase())) return `Variable no soportada: {{${nombre}}}. Solo {{Nombre}} y {{Empresa}}.`;
  }
  if (!RE_PIE_LEGAL.test(cuerpo)) return "Falta el pie legal LSSI/RGPD (responder indicando BAJA).";
  return null;
}

// Nombres femeninos que no acaban en -a y masculinos que sí (el resto se decide por la terminación).
const FEMENINOS_SIN_A = new Set(["carmen", "pilar", "mercedes", "ines", "beatriz", "raquel", "isabel", "rocio", "dolores",
  "concepcion", "rosario", "soledad", "esther", "ruth", "lourdes", "montserrat", "mar", "sol", "luz", "inmaculada",
  "consuelo", "amparo", "encarnacion", "asuncion", "milagros", "araceli", "irene", "noemi", "miriam", "sara", "abigail",
  "yaiza", "maite", "nieves", "cruz", "angeles", "merche", "maribel", "marisol", "mireia", "lidia", "alba", "elena",
  "leire", "ainhoa", "idoia", "itziar", "arantxa", "estibaliz", "edurne", "naiara", "nerea", "maitane", "iratxe", "jone"]);
const MASCULINOS_CON_A = new Set(["luca", "borja", "joshua", "jose", "nikita", "misha", "bautista", "sasha"]);

/** 'f' | 'm' | null (no se sabe: se deja el saludo de la plantilla tal cual). */
export function generoPorNombre(nombreCompleto: string | null | undefined): "f" | "m" | null {
  const primero = String(nombreCompleto || "").trim().split(/\s+/)[0] || "";
  const n = primero.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-zñ]/g, "");
  if (n.length < 2) return null;
  if (n === "maria") return "f";
  if (FEMENINOS_SIN_A.has(n)) return "f";
  if (MASCULINOS_CON_A.has(n)) return "m";
  if (n.endsWith("a")) return "f";
  return "m";
}

const COMPANERO: Record<string, string> = { o: "compañero", a: "compañera", os: "compañeros", as: "compañeras" };

/**
 * Sustitución literal: solo se reemplazan {{Nombre}} y {{Empresa}}; el resto se envía exactamente como se escribió.
 * Lanza si queda alguna variable sin sustituir (no se envía nunca un «{{…}}»).
 */
export function renderizar(plantilla: Plantilla, contacto: ContactoPlantilla): Plantilla {
  const nombre = String(contacto.nombre || "").trim();
  const empresa = String(contacto.empresa || "").trim();
  const valorNombre = nombre || (empresa ? `equipo de ${empresa}` : "estimado compañero");
  const valorEmpresa = empresa || "vuestra empresa";
  const genero = generoPorNombre(nombre);
  // «Estimado {{Nombre}}» sin nombre no puede quedar «Estimado estimado compañero»; con nombre, el género sale del nombre.
  const sustituirSaludo = (texto: string) =>
    texto.replace(/(estimad|querid)(os|as|o|a)(\s+)\{\{\s*nombre\s*\}\}/gi, (_m, raiz: string, fin: string, espacio: string) => {
      let terminacion = fin;
      if (nombre && genero && /^[oa]$/i.test(fin)) {
        terminacion = genero === "f" ? "a" : "o";
        if (fin === fin.toUpperCase()) terminacion = terminacion.toUpperCase();
      }
      return `${raiz}${terminacion}${espacio}${nombre || (empresa ? `equipo de ${empresa}` : COMPANERO[fin.toLowerCase()] ?? "compañero")}`;
    });
  const sustituir = (texto: string) =>
    sustituirSaludo(String(texto))
      .replace(/\{\{\s*nombre\s*\}\}/gi, () => valorNombre)
      .replace(/\{\{\s*empresa\s*\}\}/gi, () => valorEmpresa);

  const asunto = sustituir(plantilla.asunto);
  const cuerpo = sustituir(plantilla.cuerpo);
  if (/\{\{|\}\}/.test(asunto + cuerpo)) throw new Error("Quedan variables sin sustituir; no se envía.");
  return { asunto, cuerpo };
}

/* ---------- Respuestas a clientes (las propone la IA o se escriben a mano; SIEMPRE las aprueba una persona) ---------- */

const RE_CIFRA_DINERO = /\d[\d.,]*\s*(€|%)|\b(euros?|eur|usd|d[oó]lar(es)?)\b|\$|\biva\b/i;
const RE_COSTE = /\b(importes?|costes?|cuotas?|primas?\s+de\s+\d|por\s*ciento|porcentajes?|gratuitamente|free)\b|sin\s+(coste|cargo)/i;
const RE_EMAIL_EN_TEXTO = /[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi;
const RE_ENLACE = /\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/\S*)?/gi;
export const MAX_PALABRAS_RESPUESTA = 220;

/** Quita trucos para colar palabras vetadas: caracteres invisibles, guion blando, formas de ancho completo… */
function normalizarParaValidar(texto: string): string {
  return String(texto || "").normalize("NFKC").replace(/[­​-‏⁠﻿]/g, "");
}

function hostDe(enlace: string): string {
  try {
    return new URL(/^https?:\/\//i.test(enlace) ? enlace : `http://${enlace}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Lista de problemas (vacía = se puede enviar). Igual para lo que escribe la IA y lo que escribe una persona. */
export function validarRespuesta(cuerpo: string, { cuentaPropia = "", dominioPropio = "" }: { cuentaPropia?: string; dominioPropio?: string } = {}): string[] {
  const texto = normalizarParaValidar(cuerpo);
  const problemas: string[] = [];
  if (!texto.trim()) return ["La respuesta está vacía."];
  // También sin espacios ni signos entre letras, para cazar «pre cio» o «p.r.e.c.i.o».
  const compacto = texto.toLowerCase().replace(/[^a-záéíóúüñ€$%0-9\s]/g, "").replace(/(\b\w)\s(?=\w\b)/g, "$1");
  const prohibida = texto.match(RE_PROHIBIDAS) ?? compacto.match(RE_PROHIBIDAS);
  if (prohibida) problemas.push(`Contiene «${prohibida[0]}»: no se dan precios ni se usan palabras comerciales.`);
  const cifra = texto.match(RE_CIFRA_DINERO);
  if (cifra) problemas.push(`Habla de dinero («${cifra[0]}»): no se dan precios todavía.`);
  const coste = texto.match(RE_COSTE);
  if (coste) problemas.push(`Habla de costes («${coste[0]}»): no se dan precios todavía.`);
  if (RE_HTML.test(texto)) problemas.push("Contiene etiquetas HTML: la respuesta va en texto plano.");
  if (RE_MARKDOWN.test(texto)) problemas.push("Contiene negritas (** o __): la respuesta va en texto plano.");
  if (/\{\{|\}\}/.test(texto)) problemas.push("Quedan variables {{…}} sin sustituir.");
  const palabras = contarPalabras(texto);
  if (palabras > MAX_PALABRAS_RESPUESTA) problemas.push(`Demasiado larga (${palabras} palabras; máximo ${MAX_PALABRAS_RESPUESTA}).`);
  const emails = texto.match(RE_EMAIL_EN_TEXTO) ?? [];
  const propia = normalizarEmail(cuentaPropia);
  const emailsAjenos = emails.map(normalizarEmail).filter((e) => e !== propia);
  if (emailsAjenos.length) problemas.push(`Contiene otra dirección de correo (${emailsAjenos[0]}): solo se permite la propia.`);
  const sinEmails = emails.reduce((t, e) => t.split(e).join(" "), texto);
  const dominio = dominioPropio.toLowerCase();
  const enlacesAjenos = (sinEmails.match(RE_ENLACE) ?? []).filter((e) => {
    const host = hostDe(e);
    if (!host || /^\d+([.,]\d+)*$/.test(e)) return false; // «1.200» no es un enlace
    return !dominio || !(host === dominio || host.endsWith(`.${dominio}`));
  });
  if (enlacesAjenos.length) problemas.push(`Contiene un enlace ajeno (${enlacesAjenos[0]}): solo se permite la web propia.`);
  return problemas;
}

// Frases de «robot» que el estilo de la campaña prohíbe: avisan, pero no bloquean el envío.
const FRASES_ROBOTICAS = [
  /espero que (este|el presente) correo (le|te|os) encuentre bien/i,
  /en relaci[oó]n (a|con) (su|tu) consulta/i,
  /entiendo perfectamente (su|tu) frustraci[oó]n/i,
  /no dude(s)? en ponerse en contacto|no dudes en contactar/i,
  /estoy aqu[ií] para ayudar(le|te)/i,
  /gracias por (su|tu) pronta respuesta/i,
  /estar[eé] encantad[oa] de asistir(le|te)/i,
  /nos enorgullecemos/i,
  /quedo a (su|tu|vuestra) entera disposici[oó]n/i,
];

export function avisosEstilo(cuerpo: string): string[] {
  return FRASES_ROBOTICAS.map((re) => String(cuerpo || "").match(re))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => `Frase poco natural: «${m[0]}». Mejor ir al grano.`);
}

/** Minutos desde medianoche en hora de Madrid. */
export function minutosMadrid(fecha: Date): number {
  const partes = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(fecha);
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? "0");
  return valor("hour") * 60 + valor("minute");
}

const INICIO_RESPUESTAS = 8 * 60 + 30;
const FIN_RESPUESTAS = 21 * 60;

/**
 * Hora a la que sale una respuesta aprobada: a los 2-5 min, siempre entre las 8:30 y las 21:00 de Madrid.
 * Si cae fuera, se retrasa hasta las 8:30 (+ el mismo margen de 2-5 min). `aleatorio` en [0, 1).
 */
export function horaEnvioRespuesta(ahora: Date, aleatorio: number = Math.random()): Date {
  const retrasoMs = (120 + Math.floor(aleatorio * 181)) * 1000;
  const propuesta = new Date(ahora.getTime() + retrasoMs);
  const min = minutosMadrid(propuesta);
  if (min >= INICIO_RESPUESTAS && min < FIN_RESPUESTAS) return propuesta;
  const faltanMin = min < INICIO_RESPUESTAS ? INICIO_RESPUESTAS - min : 24 * 60 - min + INICIO_RESPUESTAS;
  return new Date(propuesta.getTime() + faltanMin * 60_000);
}
