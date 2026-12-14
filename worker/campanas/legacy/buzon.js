'use strict';

// Lectura del buzón de la cuenta (IMAP, SOLO LECTURA salvo moverAPapelera): las carpetas se abren con EXAMINE (readOnly)
// y el contenido se descarga con BODY.PEEK, así que no se marca nada como leído ni se mueve nada.
// Las marcas (leído/respondido) se consultan aparte con leerMarcas, sin descargar nada.
// Devuelve los correos recibidos (INBOX) y los enviados (carpeta Enviados) ya limpios de citas y firmas.

const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const motor = require('./envio-seguro');

const MAX_POR_CARPETA = 400;
const MAX_TEXTO = 12000;
const MAX_BYTES_MENSAJE = 400000;
// Cabecera que llevan las respuestas enviadas desde esta app: así no se confunden con las escritas a mano
const CABECERA_APP = 'x-decenal-origen';

function configImap() {
  return {
    host: process.env.IMAP_HOST || 'imap.ionos.es',
    port: Number(process.env.IMAP_PORT) || 993,
    secure: true,
    auth: { user: process.env.IMAP_USER || process.env.SMTP_USER, pass: process.env.IMAP_PASS || process.env.SMTP_PASS },
    logger: false,
    socketTimeout: 60000,
  };
}

function imapConfigurado() {
  const c = configImap();
  return Boolean(c.auth.user && c.auth.pass);
}

// ---------- Limpieza del texto (misma lógica que el email-mcp) ----------

const RE_INICIO_AVISO_LEGAL = [
  /^\s*(AVISO|NOTA|CL[AÁ]USULA)\s+(SOBRE|DE)?\s*(CONFIDENCIALIDAD|PRIVACIDAD|PROTECCI[OÓ]N DE DATOS)/i,
  /^\s*AVISO LEGAL\b/i,
  /^\s*CONFIDENCIALIDAD\s*[:.-]/i,
  /^\s*Este (mensaje|correo|e-?mail|correo electr[oó]nico)( electr[oó]nico)? (y sus|y los|y cualquier) (anexos?|adjuntos?|archivos? adjuntos?|documentos? adjuntos?)/i,
  /^\s*Este (mensaje|correo|e-?mail)\b.{0,80}\b(confidencial|dirigido (exclusiva|[uú]nica)mente|uso exclusivo)/i,
  /^\s*(La informaci[oó]n contenida en|El contenido de) (este|el presente) (mensaje|correo|e-?mail)/i,
  /^\s*(En cumplimiento|De conformidad|De acuerdo) con (lo dispuesto en )?(el |la )?(RGPD|Reglamento|LOPD|Ley Org[aá]nica|normativa)/i,
  /^\s*(CONFIDENTIALITY|LEGAL) (NOTICE|DISCLAIMER)\b/i,
  /^\s*DISCLAIMER\b/i,
];
const RE_CIERRE = /^\s*(un (cordial |afectuoso )?saludo|saludos( cordiales)?|cordialmente|atentamente|un abrazo|(muchas )?gracias( de antemano)?|(kind|best|warm) regards|regards|sincerely|(many )?thanks|thank you)\s*[,.!]*\s*$/i;

// Solo lo escrito por el remitente en este mensaje: sin texto citado, firma ni avisos legales.
function textoPropio(texto) {
  const lineas = String(texto || '').split(/\r?\n/);
  const corteCita = lineas.findIndex(l => /^\s*>/.test(l)
    || /^\s*El .{3,120} escribi[oó]:\s*$/i.test(l)
    || /^\s*On .{3,120} wrote:\s*$/i.test(l)
    || /^\s*-{2,}\s*(Original Message|Mensaje original|Forwarded message|Mensaje reenviado)\s*-{2,}/i.test(l)
    || /^\s*(De|From):\s.+$/i.test(l));
  let propias = corteCita === -1 ? lineas : lineas.slice(0, corteCita);
  const corteFirma = propias.findIndex(l => /^--\s*$/.test(l) || RE_INICIO_AVISO_LEGAL.some(re => re.test(l)));
  if (corteFirma !== -1) propias = propias.slice(0, corteFirma);
  // La despedida solo corta si va DESPUÉS del texto: un "Gracias" en la primera línea no es la firma
  const primeraConTexto = propias.findIndex(l => l.trim());
  const corteCierre = propias.findIndex((l, i) => i > primeraConTexto && RE_CIERRE.test(l));
  if (corteCierre !== -1) propias = propias.slice(0, corteCierre + 1);
  return propias.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- Mensajes propios citados dentro de la respuesta del cliente ----------
// La cuenta no guarda Enviados en el servidor, pero cuando un cliente contesta, debajo va citado lo que le escribimos.

const RE_CABECERA_CITA = /^\s*>*\s*((De|From):\s*(.+)|El .{3,200}(escribi[oó]|wrote):\s*|On .{3,200} wrote:\s*)$/i;
const RE_CAMPO_CABECERA = /^\s*>*\s*(Enviado( el)?|Sent|Para|To|CC|CCO|Asunto|Subject|Fecha|Date|Importancia|Importance)\s*:/i;
const RE_SEPARADOR = /^\s*>*\s*-{2,}\s*(Original Message|Mensaje original|Forwarded message|Mensaje reenviado)\s*-{2,}\s*$/i;

// Devuelve [{ nuestro, cliente }]: cada mensaje nuestro citado y el del cliente al que contestaba (el citado justo debajo)
function citasNuestras(texto, cuentaPropia) {
  const segmentos = [{ autor: '', lineas: [] }];
  for (const linea of String(texto || '').split(/\r?\n/)) {
    if (RE_SEPARADOR.test(linea)) continue;
    const cab = linea.match(RE_CABECERA_CITA);
    if (cab) { segmentos.push({ autor: cab[1], lineas: [] }); continue; }
    if (segmentos.length > 1 && !segmentos[segmentos.length - 1].lineas.length && RE_CAMPO_CABECERA.test(linea)) continue;
    segmentos[segmentos.length - 1].lineas.push(linea.replace(/^\s*(>\s?)+/, ''));
  }
  const propia = String(cuentaPropia || '').toLowerCase();
  const limpios = segmentos.map(s => ({
    nuestro: Boolean(s.autor) && ((propia && s.autor.toLowerCase().includes(propia)) || /\bra[uú]l\b/i.test(s.autor)),
    texto: textoPropio(s.lineas.join('\n')),
  }));
  const pares = [];
  for (let i = 1; i < limpios.length; i++) {
    if (!limpios[i].nuestro || !limpios[i].texto) continue;
    const siguiente = limpios[i + 1];
    pares.push({ nuestro: limpios[i].texto, cliente: siguiente && !siguiente.nuestro ? siguiente.texto : '' });
  }
  return pares;
}

const RE_REMITENTE_AUTOMATICO = /^(no-?reply|noreply|do-?not-?reply|donotreply|notificaci[oó]n(es)?|notifications?|newsletter|news|mailer-daemon|postmaster|bounces?|alerts?|alertas?|system|sistema)\b/i;
const RE_ASUNTO_AUTOMATICO = /fuera de (la )?oficina|out of (the )?office|respuesta autom[aá]tica|auto(matic)?[ -]?reply|automatische antwort|vacaciones|undeliverable|no entregado|delivery status|mail delivery|returned mail/i;

function esAutomatico(parsed, email) {
  const cab = parsed.headers instanceof Map ? parsed.headers : new Map();
  const precedence = String(cab.get('precedence') || '').toLowerCase();
  const autoSubmitted = String(cab.get('auto-submitted') || '').toLowerCase();
  if (RE_REMITENTE_AUTOMATICO.test(email.split('@')[0] || '')) return true;
  if (cab.has('list-unsubscribe') || cab.has('list-id') || /^(bulk|list|junk|auto_reply)$/.test(precedence)) return true;
  if (autoSubmitted && autoSubmitted !== 'no') return true;
  if (cab.has('x-autoreply') || cab.has('x-autorespond')) return true;
  return RE_ASUNTO_AUTOMATICO.test(parsed.subject || '');
}

// Remitente verificado por el servidor de correo (SPF/DKIM/DMARC). Sin cabecera no se puede saber: se da por bueno.
function remitenteVerificado(parsed) {
  const cab = parsed.headers instanceof Map ? parsed.headers : new Map();
  const valor = cab.get('authentication-results');
  const texto = (Array.isArray(valor) ? valor.join(' ') : String(valor || '')).toLowerCase();
  return !/\b(dmarc|spf|dkim)=(fail|softfail|permerror)\b/.test(texto);
}

function fechaIso(fecha) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function listaIds(valor) {
  if (!valor) return [];
  const texto = Array.isArray(valor) ? valor.join(' ') : String(valor);
  return texto.match(/<[^<>\s]+>/g) || [];
}

function aCorreo(uid, parsed) {
  const de = parsed.from?.value?.[0] || {};
  const responderA = parsed.replyTo?.value?.[0]?.address || '';
  const email = motor.normalizarEmail(de.address);
  const cab = parsed.headers instanceof Map ? parsed.headers : new Map();
  const texto = String(parsed.text || '').slice(0, MAX_TEXTO);
  return {
    uid,
    messageId: parsed.messageId || '',
    inReplyTo: listaIds(parsed.inReplyTo)[0] || '',
    references: listaIds(parsed.references),
    email,
    nombre: String(de.name || '').replace(/["']/g, '').trim().slice(0, 120),
    responderA: motor.normalizarEmail(responderA),
    para: (parsed.to?.value || []).map(d => motor.normalizarEmail(d.address)).filter(Boolean),
    asunto: String(parsed.subject || '').slice(0, 300),
    fecha: fechaIso(parsed.date),
    texto,
    propio: textoPropio(texto),
    soloHtml: !texto.trim() && typeof parsed.html === 'string' && parsed.html.length > 0,
    automatico: esAutomatico(parsed, email),
    verificado: remitenteVerificado(parsed),
    deLaApp: cab.has(CABECERA_APP),
  };
}

async function leerCarpeta(cliente, ruta, desde) {
  const correos = [];
  const candado = await cliente.getMailboxLock(ruta, { readOnly: true });
  try {
    const uids = await cliente.search({ since: desde }, { uid: true });
    if (!uids || !uids.length) return correos;
    const ultimos = uids.slice(-MAX_POR_CARPETA);
    // Solo el primer trozo de cada mensaje (el texto va al principio): los adjuntos grandes no se descargan
    for await (const m of cliente.fetch(ultimos, { uid: true, source: { maxLength: MAX_BYTES_MENSAJE } }, { uid: true })) {
      try {
        correos.push(aCorreo(m.uid, await simpleParser(m.source)));
      } catch { /* un correo ilegible no para la lectura del resto */ }
    }
  } finally {
    candado.release();
  }
  return correos;
}

// Solo las marcas del servidor (leído / respondido) de cada mensaje, sin descargar el contenido: es ligero
// y permite ver cada pocos minutos lo que otra persona ya ha abierto o contestado desde su programa de correo.
async function leerMarcas({ dias = 120 } = {}) {
  if (!imapConfigurado()) throw new Error('Faltan las credenciales del buzón.');
  const cliente = new ImapFlow(configImap());
  let errorSocket = null;
  cliente.on('error', err => { errorSocket = err; });
  const marcas = new Map();
  try {
    await cliente.connect();
    const candado = await cliente.getMailboxLock('INBOX', { readOnly: true });
    try {
      const uids = await cliente.search({ since: new Date(Date.now() - dias * 86400000) }, { uid: true });
      if (uids && uids.length) {
        for await (const m of cliente.fetch(uids.slice(-MAX_POR_CARPETA * 2), { uid: true, flags: true, envelope: true }, { uid: true })) {
          const id = m.envelope?.messageId;
          if (id) marcas.set(id, { leido: Boolean(m.flags?.has('\\Seen')), respondido: Boolean(m.flags?.has('\\Answered')) });
        }
      }
    } finally {
      candado.release();
    }
    if (errorSocket) throw errorSocket;
    return marcas;
  } finally {
    await cliente.logout().catch(() => cliente.close());
  }
}

async function carpetaEnviados(cliente) {
  const lista = await cliente.list();
  const porUso = lista.find(b => b.specialUse === '\\Sent');
  if (porUso) return porUso.path;
  const porNombre = lista.find(b => /^(sent|enviados?|elementos enviados|gesendet|gesendete objekte|sent items|sent messages)$/i.test(b.name || ''));
  return porNombre ? porNombre.path : null;
}

// { recibidos: [...], enviados: [...], carpetaEnviados }
async function leerBuzon({ dias = 120 } = {}) {
  if (!imapConfigurado()) throw new Error('Faltan las credenciales del buzón (IMAP_USER/IMAP_PASS o SMTP_USER/SMTP_PASS en .env).');
  const cliente = new ImapFlow(configImap());
  // Sin este manejador, un corte de red del socket IMAP sería una excepción no capturada y tumbaría toda la app
  let errorSocket = null;
  cliente.on('error', err => { errorSocket = err; });
  const desde = new Date(Date.now() - dias * 86400000);
  try {
    await cliente.connect();
    const recibidos = await leerCarpeta(cliente, 'INBOX', desde);
    const rutaEnviados = await carpetaEnviados(cliente);
    const enviados = rutaEnviados ? await leerCarpeta(cliente, rutaEnviados, desde) : [];
    if (errorSocket) throw errorSocket;
    return { recibidos, enviados, carpetaEnviados: rutaEnviados };
  } finally {
    await cliente.logout().catch(() => cliente.close());
  }
}

async function carpetaPapelera(cliente) {
  const lista = await cliente.list();
  const porUso = lista.find(b => b.specialUse === '\\Trash');
  if (porUso) return porUso.path;
  const porNombre = lista.find(b => /^(trash|papelera|bin|deleted items|deleted messages|elementos eliminados|gel[oö]scht(e objekte)?)$/i.test(b.name || ''));
  return porNombre ? porNombre.path : null;
}

const CARPETA_REBOTES = 'Rebotes';

// ÚNICA operación de escritura del módulo: mueve mensajes de INBOX a la Papelera del buzón, o a la carpeta «Rebotes»
// si no hay Papelera (recuperables desde el webmail). Nunca borra definitivamente ni marca nada.
async function moverAPapelera(uids) {
  if (!Array.isArray(uids) || !uids.length) return 0;
  if (!imapConfigurado()) throw new Error('Faltan las credenciales del buzón.');
  const cliente = new ImapFlow(configImap());
  let errorSocket = null;
  cliente.on('error', err => { errorSocket = err; });
  try {
    await cliente.connect();
    let destino = await carpetaPapelera(cliente);
    if (!destino) {
      // IONOS por IMAP solo expone INBOX (sin Papelera): se usa una carpeta propia «Rebotes», recuperable y fuera de la bandeja.
      destino = CARPETA_REBOTES;
      await cliente.mailboxCreate(destino).catch(() => { /* ya existía */ });
    }
    const candado = await cliente.getMailboxLock('INBOX');
    try {
      const r = await cliente.messageMove(uids, destino, { uid: true });
      if (errorSocket) throw errorSocket;
      return r ? uids.length : 0;
    } finally {
      candado.release();
    }
  } finally {
    await cliente.logout().catch(() => cliente.close());
  }
}

module.exports = { leerBuzon, leerMarcas, textoPropio, citasNuestras, imapConfigurado, moverAPapelera, CABECERA_APP };
