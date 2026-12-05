'use strict';

// Motor de envío defensivo: validación de plantillas, sustitución literal de
// variables, pausas aleatorias, horario laboral y SMTP con una conexión por envío.

const crypto = require('crypto');
const nodemailer = require('nodemailer');

const PAUSA_MIN_MS = 12000;
const PAUSA_MAX_MS = 18000;

// Palabras vetadas en un primer contacto en frío (protocolo Decenal Directo)
const RE_PROHIBIDAS = /€|\b(precios?|ofertas?|descuentos?|tarifas?|gratis|gratuit[oa]s?)\b|sin\s+compromiso/i;
const RE_HTML = /<\s*\/?\s*[a-z!][^>]*>/i;
const RE_MARKDOWN = /\*\*[^*]+\*\*|__[^_]+__/;
const RE_VARIABLE = /\{\{\s*([^}]*?)\s*\}\}/g;
const VARIABLES_PERMITIDAS = new Set(['nombre', 'empresa']);
const RE_EMAIL = /^[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}$/i;

// Errores que indican un problema general (cuenta, red, servidor): se pausa la
// campaña sin consumir el contacto, para no quemar la lista entera.
// Solo los rechazos permanentes del destinatario consumen el contacto.
function esErrorDeDestinatario(err) {
  return err && err.code === 'EENVELOPE' && Number(err.responseCode) >= 500;
}

// 4xx del servidor del destinatario (buzón con problemas, greylisting…): ese contacto falla, la campaña no tiene por qué parar
function esErrorTemporalDeDestinatario(err) {
  const codigo = Number(err && err.responseCode);
  return Boolean(err) && err.code === 'EENVELOPE' && codigo >= 400 && codigo < 500;
}

function modoReal() {
  return String(process.env.LIVE_SEND || '').trim().toLowerCase() === 'true';
}

function pausaAleatoriaMs() {
  return PAUSA_MIN_MS + crypto.randomInt(PAUSA_MAX_MS - PAUSA_MIN_MS + 1);
}

function normalizarEmail(valor) {
  return String(valor ?? '').trim().toLowerCase().replace(/^mailto:/, '');
}

function emailValido(email) {
  return email.length <= 254 && RE_EMAIL.test(email);
}

function contarPalabras(texto) {
  return String(texto || '').split(/\s+/).filter(p => /[\p{L}\p{N}]/u.test(p)).length;
}

// El pie legal es el párrafo que pide responder BAJA; se excluye del recuento.
function cuerpoSinPie(cuerpo) {
  return String(cuerpo || '').split(/\n\s*\n/).filter(p => !/indicando\s+BAJA/i.test(p)).join('\n\n');
}

function dentroHorarioLaboral(fecha = new Date()) {
  const minutos = fecha.getHours() * 60 + fecha.getMinutes();
  return (minutos >= 9 * 60 && minutos < 14 * 60) || (minutos >= 16 * 60 && minutos < 19 * 60 + 30);
}

// Devuelve un texto con el problema o null si la plantilla es válida.
function validarPlantilla({ asunto, cuerpo }) {
  const texto = `${asunto}\n${cuerpo}`;
  const prohibida = texto.match(RE_PROHIBIDAS);
  if (prohibida) return `Contiene "${prohibida[0]}": no se permiten precios ni palabras comerciales en el primer contacto.`;
  if (RE_HTML.test(texto)) return 'Contiene etiquetas HTML: el correo debe ser texto plano.';
  if (RE_MARKDOWN.test(texto)) return 'Contiene negritas (** o __): el correo debe ser texto plano.';
  for (const [, nombre] of texto.matchAll(RE_VARIABLE)) {
    if (!VARIABLES_PERMITIDAS.has(nombre.toLowerCase())) return `Variable no soportada: {{${nombre}}}. Solo {{Nombre}} y {{Empresa}}.`;
  }
  if (!/indicando\s+BAJA/i.test(cuerpo)) return 'Falta el pie legal LSSI/RGPD (responder indicando BAJA).';
  return null;
}

// Nombres femeninos que no acaban en -a y masculinos que sí (el resto se decide por la terminación).
const FEMENINOS_SIN_A = new Set(['carmen', 'pilar', 'mercedes', 'ines', 'beatriz', 'raquel', 'isabel', 'rocio', 'dolores',
  'concepcion', 'rosario', 'soledad', 'esther', 'ruth', 'lourdes', 'montserrat', 'mar', 'sol', 'luz', 'inmaculada',
  'consuelo', 'amparo', 'encarnacion', 'asuncion', 'milagros', 'araceli', 'irene', 'noemi', 'miriam', 'sara', 'abigail',
  'yaiza', 'maite', 'nieves', 'cruz', 'angeles', 'merche', 'maribel', 'marisol', 'mireia', 'lidia', 'alba', 'elena',
  'leire', 'ainhoa', 'idoia', 'itziar', 'arantxa', 'estibaliz', 'edurne', 'naiara', 'nerea', 'maitane', 'iratxe', 'jone']);
const MASCULINOS_CON_A = new Set(['luca', 'borja', 'joshua', 'jose', 'nikita', 'misha', 'bautista', 'sasha']);

// 'f' | 'm' | null (no se sabe: se deja el saludo de la plantilla tal cual).
function generoPorNombre(nombreCompleto) {
  const primero = String(nombreCompleto || '').trim().split(/\s+/)[0] || '';
  const n = primero.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-zñ]/g, '');
  if (n.length < 2) return null;
  if (n === 'maria') return 'f';
  if (FEMENINOS_SIN_A.has(n)) return 'f';
  if (MASCULINOS_CON_A.has(n)) return 'm';
  if (n.endsWith('a')) return 'f';
  return 'm';
}

// Sustitución literal: solo se reemplazan {{Nombre}} y {{Empresa}}; el resto del
// texto se envía exactamente como lo configuró el usuario.
function renderizar(plantilla, contacto) {
  const nombre = String(contacto.nombre || '').trim();
  const empresa = String(contacto.empresa || '').trim();
  const valorNombre = nombre || (empresa ? `equipo de ${empresa}` : 'estimado compañero');
  const valorEmpresa = empresa || 'vuestra empresa';
  // Si la plantilla ya dice "Estimado {{Nombre}}" (o "Querido…"), el texto de reserva no puede
  // repetir el saludo: "Estimado estimado compañero" → "Estimado compañero"
  const compañero = { o: 'compañero', a: 'compañera', os: 'compañeros', as: 'compañeras' };
  // Con nombre de persona, el género del saludo se deduce del nombre: "Estimado Ana" → "Estimada Ana"
  const genero = generoPorNombre(nombre);
  const sustituirSaludo = texto => String(texto).replace(
    /(estimad|querid)(os|as|o|a)(\s+)\{\{\s*nombre\s*\}\}/gi,
    (_, raiz, fin, espacio) => {
      let terminacion = fin;
      if (nombre && genero && /^[oa]$/i.test(fin)) {
        terminacion = genero === 'f' ? 'a' : 'o';
        if (fin === fin.toUpperCase()) terminacion = terminacion.toUpperCase();
      }
      return `${raiz}${terminacion}${espacio}${nombre || (empresa ? `equipo de ${empresa}` : compañero[fin.toLowerCase()])}`;
    },
  );
  const sustituir = texto => sustituirSaludo(texto)
    .replace(/\{\{\s*nombre\s*\}\}/gi, () => valorNombre)
    .replace(/\{\{\s*empresa\s*\}\}/gi, () => valorEmpresa);

  const asunto = sustituir(plantilla.asunto);
  const cuerpo = sustituir(plantilla.cuerpo);
  if (/\{\{|\}\}/.test(asunto + cuerpo)) throw new Error('Quedan variables sin sustituir; no se envía.');
  return { asunto, cuerpo };
}

// ---------- Respuestas a clientes (las propone la IA o se escriben a mano; SIEMPRE las aprueba una persona) ----------

// Cifras de dinero o de coste: "1.200 €", "0,8 %", "EUR 90"; y cualquier mención de moneda o de coste, aunque vaya en letra ("cien euros")
const RE_CIFRA_DINERO = /\d[\d.,]*\s*(€|%)|\b(euros?|eur|usd|d[oó]lar(es)?)\b|\$|\biva\b/i;
const RE_COSTE = /\b(importes?|costes?|cuotas?|primas?\s+de\s+\d|por\s*ciento|porcentajes?|gratuitamente|free)\b|sin\s+(coste|cargo)/i;
const RE_EMAIL_EN_TEXTO = /[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi;
// Enlaces con o sin http/www (p. ej. "otra.com/login"): se comprueba el dominio real de cada uno
const RE_ENLACE = /\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/\S*)?/gi;
const MAX_PALABRAS_RESPUESTA = 220;

// Quita trucos para colar palabras vetadas: caracteres invisibles, guion blando, formas de ancho completo…
function normalizarParaValidar(texto) {
  return String(texto || '').normalize('NFKC').replace(/[­​-‏⁠﻿]/g, '');
}

function hostDe(enlace) {
  try {
    return new URL(/^https?:\/\//i.test(enlace) ? enlace : `http://${enlace}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

// Devuelve la lista de problemas (vacía = se puede enviar). Se aplica igual a lo que escribe la IA y a lo que escribe una persona.
function validarRespuesta(cuerpo, { cuentaPropia = '', dominioPropio = '' } = {}) {
  const texto = normalizarParaValidar(cuerpo);
  const problemas = [];
  if (!texto.trim()) return ['La respuesta está vacía.'];
  // También sin espacios ni signos entre letras, para cazar "pre cio" o "p.r.e.c.i.o"
  const compacto = texto.toLowerCase().replace(/[^a-záéíóúüñ€$%0-9\s]/g, '').replace(/(\b\w)\s(?=\w\b)/g, '$1');
  const prohibida = texto.match(RE_PROHIBIDAS) || compacto.match(RE_PROHIBIDAS);
  if (prohibida) problemas.push(`Contiene "${prohibida[0]}": no se dan precios ni se usan palabras comerciales.`);
  const cifra = texto.match(RE_CIFRA_DINERO);
  if (cifra) problemas.push(`Habla de dinero ("${cifra[0]}"): no se dan precios todavía.`);
  const coste = texto.match(RE_COSTE);
  if (coste) problemas.push(`Habla de costes ("${coste[0]}"): no se dan precios todavía.`);
  if (RE_HTML.test(texto)) problemas.push('Contiene etiquetas HTML: la respuesta va en texto plano.');
  if (RE_MARKDOWN.test(texto)) problemas.push('Contiene negritas (** o __): la respuesta va en texto plano.');
  if (/\{\{|\}\}/.test(texto)) problemas.push('Quedan variables {{…}} sin sustituir.');
  const palabras = contarPalabras(texto);
  if (palabras > MAX_PALABRAS_RESPUESTA) problemas.push(`Demasiado larga (${palabras} palabras; máximo ${MAX_PALABRAS_RESPUESTA}).`);
  const emails = texto.match(RE_EMAIL_EN_TEXTO) || [];
  const emailsAjenos = emails.map(normalizarEmail).filter(e => e !== cuentaPropia);
  if (emailsAjenos.length) problemas.push(`Contiene otra dirección de correo (${emailsAjenos[0]}): solo se permite la propia.`);
  const sinEmails = emails.reduce((t, e) => t.split(e).join(' '), texto);
  const enlacesAjenos = (sinEmails.match(RE_ENLACE) || []).filter(e => {
    const host = hostDe(e);
    if (!host || /^\d+([.,]\d+)*$/.test(e)) return false; // "1.200" no es un enlace
    return !dominioPropio || !(host === dominioPropio || host.endsWith(`.${dominioPropio}`));
  });
  if (enlacesAjenos.length) problemas.push(`Contiene un enlace ajeno (${enlacesAjenos[0]}): solo se permite la web propia.`);
  return problemas;
}

// Frases de "robot" que el estilo de Decenal prohíbe: avisan, pero no bloquean el envío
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

function avisosEstilo(cuerpo) {
  return FRASES_ROBOTICAS.map(re => String(cuerpo || '').match(re)).filter(Boolean)
    .map(m => `Frase poco natural: "${m[0]}". Mejor ir al grano.`);
}

// Envía una respuesta en el mismo hilo del correo del cliente. Lleva la cabecera X-Decenal-Origen
// para que, al leer Enviados, nunca se tome como una respuesta escrita a mano.
async function enviarRespuesta({ para, asunto, cuerpo, inReplyTo, references, cuentaPropia = '', dominioPropio = '' }) {
  // Última barrera: aunque quien llame se olvide de validar, aquí no sale nada con precios
  const problemas = validarRespuesta(`${asunto}\n${cuerpo}`, { cuentaPropia, dominioPropio });
  if (problemas.length) throw Object.assign(new Error(`Bloqueado por seguridad: ${problemas.join(' ')}`), { code: 'EVALIDACION' });
  if (!emailValido(normalizarEmail(para))) throw Object.assign(new Error('Destinatario no válido'), { code: 'EVALIDACION' });
  if (!modoReal()) {
    return { simulado: true, codigo: '250', respuesta: '250 2.0.0 OK (Simulado)', messageId: null };
  }
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw Object.assign(new Error('SMTP_USER o SMTP_PASS vacíos en .env'), { code: 'EAUTH' });
  }
  const transporte = nodemailer.createTransport(configSmtp());
  try {
    const cadena = [...new Set([...(references || []), inReplyTo].filter(Boolean))].slice(-10);
    const info = await transporte.sendMail({
      from: { name: process.env.FROM_NAME || 'Raúl Córdoba', address: process.env.SMTP_USER },
      to: para,
      subject: asunto,
      text: cuerpo,
      inReplyTo: inReplyTo || undefined,
      references: cadena.length ? cadena : undefined,
      headers: { 'X-Decenal-Origen': 'respuesta-app' },
    });
    const codigo = (String(info.response || '').match(/^\d{3}/) || ['250'])[0];
    return { simulado: false, codigo, respuesta: String(info.response || ''), messageId: info.messageId || null };
  } finally {
    transporte.close();
  }
}

function huellaEnvio(email, asunto, cuerpo) {
  return crypto.createHash('sha256').update(`${email}\n${asunto}\n${cuerpo}`).digest('hex').slice(0, 16);
}

function configSmtp() {
  return {
    host: process.env.SMTP_HOST || 'smtp.ionos.es',
    port: Number(process.env.SMTP_PORT) || 465,
    secure: String(process.env.SMTP_SECURE ?? 'true').toLowerCase() === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 45000,
  };
}

// Sin pool: cada envío abre y cierra su propia conexión, así las pausas de
// 12-18 s nunca dejan un socket muerto (ECONNRESET).
async function enviarCorreo({ para, asunto, cuerpo }) {
  if (!modoReal()) {
    return { simulado: true, codigo: '250', respuesta: '250 2.0.0 OK (Simulado)', messageId: null };
  }
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw Object.assign(new Error('SMTP_USER o SMTP_PASS vacíos en .env'), { code: 'EAUTH' });
  }
  const transporte = nodemailer.createTransport(configSmtp());
  try {
    const info = await transporte.sendMail({
      from: { name: process.env.FROM_NAME || 'Raúl Córdoba', address: process.env.SMTP_USER },
      to: para,
      subject: asunto,
      text: cuerpo,
      headers: { 'List-Unsubscribe': `<mailto:${process.env.SMTP_USER}?subject=BAJA>` },
    });
    const codigo = (String(info.response || '').match(/^\d{3}/) || ['250'])[0];
    return { simulado: false, codigo, respuesta: String(info.response || ''), messageId: info.messageId || null };
  } finally {
    transporte.close();
  }
}

module.exports = {
  PAUSA_MIN_MS,
  PAUSA_MAX_MS,
  RE_PROHIBIDAS,
  modoReal,
  pausaAleatoriaMs,
  normalizarEmail,
  emailValido,
  contarPalabras,
  cuerpoSinPie,
  dentroHorarioLaboral,
  validarPlantilla,
  renderizar,
  huellaEnvio,
  enviarCorreo,
  validarRespuesta,
  avisosEstilo,
  enviarRespuesta,
  esErrorDeDestinatario,
  esErrorTemporalDeDestinatario,
};
