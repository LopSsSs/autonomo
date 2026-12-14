/**
 * Trabajador de campañas de Autónomo (va en el servidor, 24 h): envía la cola, lee el buzón, limpia contactos con IA
 * y envía las respuestas que una persona ha aprobado en la pestaña «Campañas».
 *
 * Seguridad:
 * - Entra con la clave PÚBLICA (anon) de Supabase + su token propio: solo puede llamar a las funciones camp_*.
 * - Doble cerrojo para enviar de verdad: la campaña en modo «real» Y LIVE_SEND=true aquí.
 * - Nunca repite un envío dudoso: si se corta a mitad, la fila queda «incierto» y la decide una persona.
 * - Los registros nunca llevan correos completos ni contraseñas.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { minutosMadrid, pausaAleatoriaMs, RE_PIE_LEGAL, validarRespuesta } from "../../src/lib/campanas/plantilla";
import { buzon, ia, motor, seguroQueNoSalio, type CorreoBuzon } from "./legacy";
import {
  anonimizar, asuntoRespuesta, clasificarErrorSmtp, codigoDeRespuesta, decidirBaja, elegirEjemplos, enmascarar, esRebote, ultimaBarrera,
  MAX_FALLOS_LOGIN_TEMPORALES, automaticaSinInteres, esAvisoDeRebote, type ResultadoEnvio,
} from "./logica";

const VERSION = "campanas-1.0.0";

function requerida(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) {
    console.error(`Falta la variable ${nombre} (ver .env.example).`);
    process.exit(1);
  }
  return v;
}

const TOKEN = requerida("CAMP_TOKEN");
const supabase = createClient(requerida("SUPABASE_URL"), requerida("SUPABASE_ANON_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const LIVE = motor.modoReal();
const CUENTA_PROPIA = String(process.env.SMTP_USER ?? "").trim().toLowerCase();
const DOMINIO_PROPIO = CUENTA_PROPIA.split("@")[1] ?? "";
const FIRMA = (process.env.FIRMA_RESPUESTA ?? "").replace(/\\n/g, "\n").trim();
const LEER_BUZON = process.env.LEER_BUZON !== "false" && buzon.imapConfigurado();
const BORRAR_REBOTES = process.env.BORRAR_REBOTES !== "false"; // rebotes → Papelera tras registrarlos (recuperables)
const DIR_CONOCIMIENTO = process.env.CONOCIMIENTO_DIR ?? "";
const EXCLUIDOS_CONOCIMIENTO = new Set(["precios.md"]); // la IA nunca ve la tabla de precios

const LATIDO_MS = 20_000;
const BUZON_MS = 10 * 60_000;
const RESPUESTAS_MS = 15_000;
const LIMPIEZA_MS = 60_000;
const ENTRE_RESPUESTAS_MS = 60_000;
const MAX_RESPUESTAS_HORA = 20;

const estado = { texto: "arrancando", mensaje: "" as string, siguiente: null as Date | null, buzonLeido: null as Date | null };
let parar = false;
let enviando = false;

function log(tipo: string, texto: string): void {
  console.log(`${new Date().toISOString()} [${tipo}] ${texto}`);
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function dormirSalvoParada(ms: number): Promise<void> {
  const fin = Date.now() + ms;
  while (!parar && Date.now() < fin) await dormir(Math.min(1000, fin - Date.now()));
}

async function rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(nombre, { p_token: TOKEN, ...args });
  if (error) throw new Error(`${nombre}: ${error.message}`);
  return data as T;
}

/** Un resultado de envío NO puede perderse: se reintenta y, si la base de datos no responde, el proceso se para
 *  (al volver, camp_arrancar deja la fila «incierto»: nunca se reenvía sola). */
async function guardarResultado(id: string, r: ResultadoEnvio): Promise<void> {
  for (let intento = 1; intento <= 6; intento++) {
    try {
      await rpc("camp_resultado_envio", {
        p_envio: id, p_estado: r.estado, p_codigo: r.codigo, p_error: r.error, p_message_id: r.messageId, p_pausar: r.pausar,
      });
      return;
    } catch (err) {
      log("ERROR", `No se pudo guardar el resultado (intento ${intento}): ${String((err as Error).message).slice(0, 200)}`);
      await dormir(intento * 5000);
    }
  }
  log("ERROR", "Base de datos inaccesible tras un envío: el trabajador se detiene para no duplicar nada.");
  process.exit(2);
}

// ---------------------------------------------------------------- Envío de la cola

type Tomado =
  | { espera: string; campana_id?: string }
  | { id: string; campana_id: string; modo: "simulacion" | "real"; email: string; asunto: string; cuerpo: string; gate: boolean };

const ESPERAS: Record<string, { texto: string; ms: number }> = {
  en_curso: { texto: "Hay un envío en curso", ms: 15_000 },
  sin_campanas: { texto: "Sin campañas en marcha", ms: 30_000 },
  fuera_de_horario: { texto: "Fuera del horario laboral (L-V 9-14 y 16-19:30)", ms: 120_000 },
  tope_hora: { texto: "Tope de envíos por hora alcanzado", ms: 60_000 },
  revision: { texto: "Gate: esperando tu revisión de los 10 primeros", ms: 30_000 },
  cola_vacia: { texto: "Cola vacía", ms: 30_000 },
  muchas_bajas: { texto: "Saltando contactos dados de baja", ms: 2_000 },
};

async function enviarUno(t: Extract<Tomado, { id: string }>): Promise<ResultadoEnvio> {
  const barrera = ultimaBarrera(t);
  if (barrera) return { estado: "error", codigo: null, error: `Bloqueado: ${barrera}`, messageId: null, pausar: `Bloqueado por seguridad: ${barrera}` };
  if (t.modo !== "real") return { estado: "simulado", codigo: "250", error: null, messageId: null, pausar: null };
  if (!LIVE) {
    return {
      estado: "pendiente", codigo: null, error: "El trabajador está en simulación (LIVE_SEND)", messageId: null,
      pausar: "La campaña es real, pero el trabajador está en modo simulación: no se ha enviado nada.",
    };
  }
  try {
    const r = await motor.enviarCorreo({ para: t.email, asunto: t.asunto, cuerpo: t.cuerpo });
    return { estado: r.simulado ? "simulado" : "enviado", codigo: codigoDeRespuesta(r.respuesta), error: null, messageId: r.messageId, pausar: null };
  } catch (err) {
    return clasificarErrorSmtp(err);
  }
}

async function bucleEnvios(): Promise<void> {
  let fallosLoginSeguidos = 0;
  while (!parar) {
    let t: Tomado;
    try {
      t = await rpc<Tomado>("camp_tomar_envio", {});
    } catch (err) {
      estado.texto = "error";
      estado.mensaje = `Sin conexión con la base de datos: ${String((err as Error).message).slice(0, 150)}`;
      await dormirSalvoParada(30_000);
      continue;
    }
    if ("espera" in t) {
      const e = ESPERAS[t.espera] ?? { texto: t.espera, ms: 30_000 };
      estado.texto = "esperando";
      estado.mensaje = e.texto;
      estado.siguiente = null;
      await dormirSalvoParada(e.ms);
      continue;
    }
    enviando = true;
    estado.texto = "enviando";
    const r = await enviarUno(t);
    // Login frenado temporalmente por el servidor (454): se espera y se reintenta; solo si se repite se pausa la campaña.
    if (r.reintentarEnMs) {
      fallosLoginSeguidos++;
      if (fallosLoginSeguidos >= MAX_FALLOS_LOGIN_TEMPORALES) {
        r.pausar = `El servidor de correo frena el login de forma temporal (${fallosLoginSeguidos} intentos seguidos, EAUTH 454): campaña pausada. No es la contraseña; espera unos 30 min y reanuda. Este contacto sigue en la cola.`;
        r.reintentarEnMs = undefined;
      }
    } else {
      fallosLoginSeguidos = 0;
    }
    await guardarResultado(t.id, r);
    enviando = false;
    log(r.estado.toUpperCase(), `${enmascarar(t.email)}${t.gate ? " (gate)" : ""}${r.error ? ` · ${r.error}` : ""}`);
    if (r.pausar) log("PAUSA", r.pausar);
    const pausa = r.reintentarEnMs ?? pausaAleatoriaMs();
    estado.siguiente = new Date(Date.now() + pausa);
    estado.mensaje = `Último: ${r.estado}`;
    await dormirSalvoParada(pausa);
  }
}

// ---------------------------------------------------------------- Buzón (IMAP, solo lectura)

const CLASIFICACION_IA: Record<string, string> = { caliente: "interesado", tibio_futuro: "informacion" };

async function procesarCorreo(c: CorreoBuzon): Promise<void> {
  const automatico = c.automatico || esRebote(c);
  // Automática que remite a otra dirección: se deja visible como pendiente (hay que escribir allí), no se esconde.
  const ocultarComoAutomatica = automatico && automaticaSinInteres(c, CUENTA_PROPIA);
  const decisionLocal = decidirBaja(c, null);
  const { data, error } = await supabase.rpc("camp_guardar_respuesta", {
    p_token: TOKEN,
    p_r: {
      message_id: c.messageId, de_email: c.email, de_nombre: c.nombre, asunto: c.asunto, texto: c.propio || c.texto, fecha: c.fecha,
      in_reply_to: c.inReplyTo || null, referencias: c.references.slice(-20),
      clasificacion: decisionLocal.posible ? "baja" : ocultarComoAutomatica ? "automatico" : "otro",
    },
  });
  if (error) throw new Error(`camp_guardar_respuesta: ${error.message}`);
  const r = data as { ignorado?: boolean; id?: string; nuevo?: boolean };
  if (r.ignorado || !r.id || !r.nuevo) return; // no es de la campaña (no se guarda nada) o ya estaba

  // Baja: explícita («BAJA») sin IA; si no, la IA solo ve correos de contactos de la campaña.
  let decision = decisionLocal;
  if (!decision.registrar && (!automatico || ia.RE_BAJA_LOCAL.test(`${c.asunto}\n${c.propio}`))) {
    decision = decidirBaja(c, await ia.detectarBaja(`${c.asunto}\n${c.propio || c.texto}`));
  }
  if (decision.registrar) {
    await rpc("camp_registrar_baja", { p_email: c.email, p_motivo: `Respondió pidiendo la baja (${c.asunto.slice(0, 80)})` });
    log("BAJA", enmascarar(c.email));
  }
  if (decision.posible) await rpc("camp_clasificar_respuesta", { p_id: r.id, p_clasificacion: "baja" });
  log("RESPUESTA", `${enmascarar(c.email)}${decision.posible ? " · baja" : ocultarComoAutomatica ? " · automática" : automatico ? " · automática con otra dirección (pendiente)" : ""}`);

  // Tus contestaciones a mano van citadas en la respuesta del cliente: son ejemplos para la IA (anonimizados).
  for (const { nuestro, cliente } of buzon.citasNuestras(c.texto, CUENTA_PROPIA)) {
    if (!cliente || RE_PIE_LEGAL.test(nuestro)) continue; // el correo de la campaña no es una contestación
    await rpc("camp_guardar_ejemplo", { p_cliente: anonimizar(cliente), p_respuesta: anonimizar(nuestro) });
  }
}

async function sincronizarMarcas(): Promise<void> {
  const marcas = await buzon.leerMarcas({ dias: 60 });
  const ids = [...marcas.keys()];
  if (!ids.length) return;
  const conocidas = new Set(await rpc<string[]>("camp_respuestas_conocidas", { p_ids: ids }));
  const lista = ids.filter((id) => conocidas.has(id)).map((id) => {
    const m = marcas.get(id);
    return { message_id: id, leida: m?.leido ?? false, contestada: m?.respondido ?? false };
  });
  if (lista.length) await rpc("camp_marcas", { p_marcas: lista });
}

async function leerBuzonUnaVez(): Promise<void> {
  const { recibidos } = await buzon.leerBuzon({ dias: 30 });
  const candidatos = recibidos.filter((c) => c.messageId && c.email && c.email !== CUENTA_PROPIA && !c.deLaApp);
  const conocidas = new Set(candidatos.length ? await rpc<string[]>("camp_respuestas_conocidas", { p_ids: candidatos.map((c) => c.messageId) }) : []);
  for (const c of candidatos.sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    if (parar) return;
    if (conocidas.has(c.messageId)) continue;
    try {
      await procesarCorreo(c);
    } catch (err) {
      log("ERROR", `Correo de ${enmascarar(c.email)}: ${String((err as Error).message).slice(0, 200)}`);
    }
  }
  try {
    await limpiarRebotes(candidatos);
  } catch (err) {
    log("ERROR", `No se pudieron mover los rebotes a la Papelera: ${String((err as Error).message).slice(0, 200)}`);
  }
  await sincronizarMarcas();
  estado.buzonLeido = new Date();
}

/** Mueve a la Papelera los avisos de rebote («Mail Delivery System»), solo los que la app ya tiene guardados.
 *  Recuperables desde el webmail; se desactiva con BORRAR_REBOTES=false. */
async function limpiarRebotes(candidatos: CorreoBuzon[]): Promise<void> {
  if (!BORRAR_REBOTES) return;
  const rebotes = candidatos.filter(esAvisoDeRebote);
  if (!rebotes.length) return;
  const guardados = new Set(await rpc<string[]>("camp_respuestas_conocidas", { p_ids: rebotes.map((c) => c.messageId) }));
  const uids = rebotes.filter((c) => guardados.has(c.messageId)).map((c) => c.uid).slice(0, 200);
  if (!uids.length) return;
  const n = await buzon.moverAPapelera(uids);
  log("BUZON", `${n} aviso(s) de rebote movidos fuera de la bandeja de entrada (Papelera o carpeta «Rebotes»)`);
}

async function bucleBuzon(): Promise<void> {
  if (!LEER_BUZON) {
    log("INFO", "Lectura del buzón desactivada (sin IMAP o LEER_BUZON=false).");
    return;
  }
  while (!parar) {
    try {
      await leerBuzonUnaVez();
    } catch (err) {
      log("ERROR", `No se pudo leer el buzón: ${String((err as Error).message).slice(0, 200)}`);
    }
    await dormirSalvoParada(BUZON_MS);
  }
}

// ---------------------------------------------------------------- Respuestas (propuestas IA y envíos aprobados)

type TrabajoRespuestas = {
  proponer: { id: string; de_email: string; de_nombre: string; asunto: string; texto: string }[];
  enviar: { id: string; para: string; asunto: string; texto: string; message_id: string; referencias: string[] | null; cliente_texto?: string }[];
  ejemplos: { cliente: string; respuesta: string }[];
};

function leerConocimiento(): string[] {
  if (!DIR_CONOCIMIENTO) return [];
  try {
    return readdirSync(DIR_CONOCIMIENTO)
      .filter((f) => f.toLowerCase().endsWith(".md") && !EXCLUIDOS_CONOCIMIENTO.has(f.toLowerCase()))
      .map((f) => readFileSync(path.join(DIR_CONOCIMIENTO, f), "utf8"));
  } catch {
    return [];
  }
}

const conFirma = (cuerpo: string) => (FIRMA ? `${cuerpo.trim()}\n\n${FIRMA}` : cuerpo.trim());
const opcionesValidacion = { cuentaPropia: CUENTA_PROPIA, dominioPropio: DOMINIO_PROPIO };

async function proponer(r: TrabajoRespuestas["proponer"][number], ejemplos: TrabajoRespuestas["ejemplos"]): Promise<void> {
  try {
    // Hay cientos de ejemplos guardados: la IA ve los últimos y los más parecidos a este correo.
    const elegidos = elegirEjemplos(`${r.asunto}\n${r.texto}`, ejemplos);
    const base = { correo: { nombre: r.de_nombre, asunto: r.asunto, propio: r.texto, texto: r.texto }, ejemplos: elegidos, conocimiento: leerConocimiento() };
    let p = await ia.proponerRespuesta(base);
    // Si se le escapa algo vetado, se le pide UNA vez que lo reescriba; si vuelve a fallar, llega bloqueada para editarla.
    const fallos = validarRespuesta(conFirma(p.cuerpo), opcionesValidacion);
    if (fallos.length) {
      try { p = await ia.proponerRespuesta({ ...base, corregir: fallos }); } catch { /* se queda la primera */ }
    }
    await rpc("camp_guardar_propuesta", { p_id: r.id, p_texto: conFirma(p.cuerpo), p_error: null });
    const clas = CLASIFICACION_IA[p.clasificacion];
    if (clas) await rpc("camp_clasificar_respuesta", { p_id: r.id, p_clasificacion: clas });
    log("IA", `Propuesta lista para ${enmascarar(r.de_email)}`);
  } catch (err) {
    await rpc("camp_guardar_propuesta", { p_id: r.id, p_texto: null, p_error: `La IA no pudo proponer: ${String((err as Error).message).slice(0, 200)}` });
  }
}

let ventanaRespuestas: number[] = [];

async function enviarRespuestaAprobada(r: TrabajoRespuestas["enviar"][number]): Promise<void> {
  // Antes de enviar se miran las marcas del buzón: si ya la contestaste desde el correo, no sale una segunda.
  if (LEER_BUZON) {
    try { await sincronizarMarcas(); } catch { /* si el buzón falla, la comprobación de estado sigue en la base de datos */ }
  }
  if (!(await rpc<boolean>("camp_tomar_respuesta", { p_id: r.id }))) return;
  if (!LIVE) {
    await rpc("camp_resultado_respuesta", { p_id: r.id, p_error: "No salió: el trabajador está en modo simulación (LIVE_SEND)." });
    return;
  }
  const pasa = (a: string) => validarRespuesta(a, opcionesValidacion).length === 0;
  try {
    await motor.enviarRespuesta({
      para: r.para, asunto: asuntoRespuesta(r.asunto, pasa), cuerpo: r.texto, inReplyTo: r.message_id,
      references: r.referencias ?? [], cuentaPropia: CUENTA_PROPIA, dominioPropio: DOMINIO_PROPIO,
    });
  } catch (err) {
    const msg = String((err as Error).message).slice(0, 250);
    await rpc("camp_resultado_respuesta", {
      p_id: r.id, p_error: seguroQueNoSalio(err) ? `No salió: ${msg}` : `Incierto: ${msg} (comprueba en el buzón si salió antes de reintentar)`,
    });
    log("ERROR", `Respuesta a ${enmascarar(r.para)}: ${msg}`);
    return;
  }
  ventanaRespuestas.push(Date.now());
  await rpc("camp_resultado_respuesta", { p_id: r.id, p_error: null });
  log("RESPUESTA_ENVIADA", enmascarar(r.para));
  // Cada respuesta que apruebas y sale queda como ejemplo (anonimizada): la IA aprende de cómo contestas.
  const nuestro = FIRMA ? r.texto.replace(FIRMA, "").trim() : r.texto.trim();
  if (r.cliente_texto && nuestro && !RE_PIE_LEGAL.test(nuestro)) {
    try {
      await rpc("camp_guardar_ejemplo", { p_cliente: anonimizar(r.cliente_texto), p_respuesta: anonimizar(nuestro) });
    } catch { /* guardar el ejemplo no es crítico: la respuesta ya salió */ }
  }
}

async function bucleRespuestas(): Promise<void> {
  while (!parar) {
    try {
      const t = await rpc<TrabajoRespuestas>("camp_trabajo_respuestas", {});
      for (const r of t.proponer) await proponer(r, t.ejemplos);
      const ahora = Date.now();
      ventanaRespuestas = ventanaRespuestas.filter((x) => ahora - x < 3_600_000);
      const ultima = ventanaRespuestas[ventanaRespuestas.length - 1];
      const min = minutosMadrid(new Date());
      const enHorario = min >= 8 * 60 + 30 && min < 21 * 60;
      const [siguiente] = t.enviar;
      if (siguiente && enHorario && ventanaRespuestas.length < MAX_RESPUESTAS_HORA && (!ultima || ahora - ultima >= ENTRE_RESPUESTAS_MS)) {
        await enviarRespuestaAprobada(siguiente);
      }
    } catch (err) {
      log("ERROR", `Respuestas: ${String((err as Error).message).slice(0, 200)}`);
    }
    await dormirSalvoParada(RESPUESTAS_MS);
  }
}

// ---------------------------------------------------------------- Limpieza de nombres con IA

async function bucleLimpieza(): Promise<void> {
  while (!parar) {
    try {
      const lote = await rpc<{ id: string; nombre: string; empresa: string }[]>("camp_limpieza_pendiente", { p_limite: 80 });
      if (lote.length) {
        const { contactos, fuente } = await ia.limpiarContactos(lote.map((c) => ({ nombre: c.nombre ?? "", empresa: c.empresa ?? "" })));
        const filas = lote.map((c, i) => ({ id: c.id, nombre: contactos[i]?.nombre ?? c.nombre, empresa: contactos[i]?.empresa ?? c.empresa }));
        const n = await rpc<number>("camp_guardar_limpieza", { p_filas: filas });
        log("LIMPIEZA", `${n} contacto(s) limpiados (${fuente})`);
        continue; // puede haber más: sin esperar
      }
    } catch (err) {
      log("ERROR", `Limpieza: ${String((err as Error).message).slice(0, 200)}`);
    }
    await dormirSalvoParada(LIMPIEZA_MS);
  }
}

// ---------------------------------------------------------------- Latido y arranque

async function bucleLatido(): Promise<void> {
  while (!parar) {
    try {
      await rpc("camp_latido", {
        p_estado: estado.texto, p_mensaje: estado.mensaje, p_siguiente: estado.siguiente?.toISOString() ?? null,
        p_buzon: estado.buzonLeido?.toISOString() ?? null,
      });
    } catch (err) {
      log("ERROR", `Latido: ${String((err as Error).message).slice(0, 200)}`);
    }
    await dormirSalvoParada(LATIDO_MS);
  }
}

function alParar(senal: string): void {
  if (parar) return;
  parar = true;
  log("INFO", `${senal}: parando${enviando ? " cuando termine el envío en curso" : ""}…`);
  // Margen para el envío en curso (el SMTP corta solo a los 45 s); después se sale igualmente.
  setTimeout(() => process.exit(0), 60_000).unref();
}

async function main(): Promise<void> {
  const r = await rpc<{ pausadas: number; inciertos: number }>("camp_arrancar", { p_live: LIVE, p_version: VERSION });
  log("INFO", `Trabajador ${VERSION} en marcha · ${LIVE ? "ENVÍO REAL" : "SIMULACIÓN"} · buzón ${LEER_BUZON ? "sí" : "no"}`);
  if (r.pausadas) log("INFO", `${r.pausadas} campaña(s) pausada(s) por el reinicio: se reanudan desde la app.`);
  if (r.inciertos) log("INFO", `${r.inciertos} envío(s) quedaron «incierto»: revísalos en la app.`);
  process.on("SIGTERM", () => alParar("SIGTERM"));
  process.on("SIGINT", () => alParar("SIGINT"));
  await Promise.all([bucleLatido(), bucleEnvios(), bucleBuzon(), bucleRespuestas(), bucleLimpieza()]);
  log("INFO", "Parado.");
  process.exit(0);
}

main().catch((err: unknown) => {
  log("ERROR", `No se pudo arrancar: ${String((err as Error).message).slice(0, 300)}`);
  process.exit(1);
});
