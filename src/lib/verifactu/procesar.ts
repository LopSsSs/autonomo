/**
 * Trabajador de la cola de remisión VERI*FACTU.
 *   1. vf_lote_tomar: la base de datos entrega el siguiente lote listo (orden de cadena, ≤ 1000 registros,
 *      respetando el TiempoEsperaEnvio de la AEAT) y lo marca «enviando» con un bloqueo de 3 minutos.
 *   2. Se genera el XML (o se reutiliza el ya fijado en un intento anterior), se valida y se envía por SOAP + mTLS.
 *   3. vf_lote_resultado: se guarda la comunicación completa y el estado de cada registro. Lo que no tenga respuesta
 *      vuelve a «pendiente» con espera creciente (1, 2, 4… hasta 60 min). Nada queda «aceptado» sin respuesta de la AEAT.
 * Si el servidor se reinicia a mitad, el bloqueo caduca y el lote se vuelve a tomar; si la AEAT ya lo tenía,
 * responde «duplicado» y se toma el estado que consta allí (ver respuesta.ts).
 * Imports relativos: también lo usa la función programada de Netlify (netlify/functions/verifactu-cola.mts).
 */
import { descifrarMaterial, ErrorCertificado } from "./cert";
import { estadoInterno, leerRespuesta } from "./respuesta";
import { ENDPOINTS, ErrorTransporte, transporteHttps, type Entorno, type Transporte } from "./soap";
import { problemasProductor, sistemaInformatico } from "./sistema";
import { ErrorValidacionXml, sobreSoap, xmlRegFactu, xmlRegistro, type ElementoLote } from "./xml";

export type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

export type Lote = {
  empresa_id: string;
  entorno: Entorno;
  empresa: { nif: string; nombre: string; numero_instalacion: string };
  certificado: { cifrado: string; titular_nif: string | null } | null;
  registros: ElementoLote[];
};

export type ResumenLote = {
  empresa_id: string;
  entorno: Entorno;
  registros: number;
  resultado: "respuesta" | "error";
  estadoEnvio?: string | null;
  aceptados?: number;
  conErrores?: number;
  rechazados?: number;
  error?: string;
};

export type OpcionesCola = {
  rpc: Rpc;
  token: string;
  empresaId?: string | null;
  transporte?: Transporte;
  timeoutMs?: number;
  /** Tiempo total máximo de trabajo (para no superar el límite de la función). */
  presupuestoMs?: number;
  maxLotes?: number;
  claveCert?: Buffer;
  env?: Record<string, string | undefined>;
};

async function llamar<T>(rpc: Rpc, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export async function procesarLote(lote: Lote, o: OpcionesCola): Promise<ResumenLote> {
  const transporte = o.transporte ?? transporteHttps;
  // En producción solo se habla con la AEAT de verdad: no hay transporte simulado posible.
  if (lote.entorno === "produccion" && transporte !== transporteHttps) {
    throw new Error("En producción solo se admite el transporte real con la AEAT");
  }
  const endpoint = ENDPOINTS[lote.entorno];
  const ids = lote.registros.map((r) => r.registro.id);
  const base = { empresa_id: lote.empresa_id, entorno: lote.entorno, endpoint, registros: ids, iniciado_at: new Date().toISOString() };
  const resumen: ResumenLote = { empresa_id: lote.empresa_id, entorno: lote.entorno, registros: ids.length, resultado: "error" };

  let peticion: string | null = null;
  const xmls: { registro_id: string; xml: string }[] = [];
  try {
    if (!lote.certificado?.cifrado) throw new ErrorCertificado("No hay certificado electrónico configurado");
    const fallosProductor = problemasProductor(lote.entorno, o.env);
    if (fallosProductor.length) throw new Error(`Configuración del productor incompleta: ${fallosProductor.join("; ")}`);
    const sis = sistemaInformatico(lote.empresa.numero_instalacion, o.env);
    if (!/^[A-Z0-9]{9}$/.test(sis.nif) || sis.numeroInstalacion.length < 1 || sis.numeroInstalacion.length > 100) {
      throw new Error("Configuración del sistema informático no válida (NIF del productor o número de instalación)");
    }
    const invalidos: { registro_id: string; estado: "rechazado"; codigo: string; descripcion: string }[] = [];
    for (const el of lote.registros) {
      if (el.registro.xml) {
        xmls.push({ registro_id: el.registro.id, xml: el.registro.xml });
        continue;
      }
      try {
        xmls.push({ registro_id: el.registro.id, xml: xmlRegistro(el, sis) });
      } catch (err) {
        if (err instanceof ErrorValidacionXml) {
          invalidos.push({
            registro_id: el.registro.id,
            estado: "rechazado",
            codigo: "VALIDACION_XML",
            descripcion: err.message,
          });
        } else {
          throw err;
        }
      }
    }
    if (invalidos.length > 0) {
      const msg =
        invalidos.length === 1
          ? invalidos[0].descripcion
          : `${invalidos.length} registros no cumplen el esquema de la AEAT: ${invalidos[0].descripcion}`;
      // Los registros con ErrorValidacionXml local pasan a «rechazado» (estado existente en 0008/0010) para no
      // reintentarse eternamente ni bloquear la cadena. No se envía SOAP en esta pasada para evitar grabar un CSV
      // de la AEAT en registros no remitidos; los registros válidos restantes vuelven a «pendiente».
      await llamar(o.rpc, "vf_lote_resultado", {
        p_token: o.token,
        p: { ...base, duracion_ms: null, peticion_xml: null, error: msg, xmls: [], lineas: invalidos },
      });
      return { ...resumen, rechazados: invalidos.length, error: msg };
    }
    peticion = sobreSoap(xmlRegFactu({ nif: lote.empresa.nif, nombre: lote.empresa.nombre }, xmls.map((x) => x.xml)));
    const material = descifrarMaterial(lote.certificado.cifrado, o.claveCert);

    const http = await transporte(endpoint, peticion, material, o.timeoutMs ?? 20_000);
    const r = leerRespuesta(http.cuerpo);
    if (r.tipo !== "respuesta") {
      const msg =
        r.tipo === "fault"
          ? `La AEAT devolvió un error SOAP${r.codigo ? ` (${r.codigo})` : ""}: ${r.mensaje}`
          : `Respuesta no reconocida de la AEAT (HTTP ${http.status})`;
      await llamar(o.rpc, "vf_lote_resultado", {
        p_token: o.token,
        p: { ...base, duracion_ms: http.ms, http_status: http.status, peticion_xml: peticion, respuesta_xml: http.cuerpo, error: msg, xmls },
      });
      return { ...resumen, error: msg };
    }
    // Correspondencia línea de respuesta → registro: (operación, número, fecha) con cola FIFO para no colisionar
    // cuando dos registros del lote comparten operación y número (distinta fecha o subsanación en el mismo lote).
    const clave = (op: string, num: string, fecha: string) => `${op}|${num}|${fecha}`;
    const colas = new Map<string, string[]>();
    for (const el of lote.registros) {
      const k = clave(el.registro.tipo === "alta" ? "Alta" : "Anulacion", el.registro.num_serie, el.registro.fecha_expedicion);
      const cola = colas.get(k);
      if (cola) cola.push(el.registro.id);
      else colas.set(k, [el.registro.id]);
    }
    const lineas = r.lineas
      .map((l) => {
        const id = colas.get(clave(l.operacion, l.numSerie, l.fecha))?.shift();
        if (!id) return null;
        const est = estadoInterno(l);
        return { registro_id: id, estado: est.estado, codigo: est.codigo, descripcion: est.descripcion };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    await llamar(o.rpc, "vf_lote_resultado", {
      p_token: o.token,
      p: {
        ...base,
        duracion_ms: http.ms,
        http_status: http.status,
        estado_envio: r.estadoEnvio,
        csv: r.csv,
        tiempo_espera: r.tiempoEspera,
        peticion_xml: peticion,
        respuesta_xml: http.cuerpo,
        xmls,
        lineas,
      },
    });
    return {
      ...resumen,
      resultado: "respuesta",
      estadoEnvio: r.estadoEnvio,
      aceptados: lineas.filter((l) => l.estado === "aceptado").length,
      conErrores: lineas.filter((l) => l.estado === "aceptado_con_errores").length,
      rechazados: lineas.filter((l) => l.estado === "rechazado").length,
    };
  } catch (e) {
    const msg =
      e instanceof ErrorTransporte
        ? `Sin conexión con la AEAT: ${e.message}`
        : e instanceof ErrorValidacionXml || e instanceof ErrorCertificado
          ? e.message
          : `Error interno: ${(e as Error).message}`;
    // Fallo antes de obtener respuesta: los registros vuelven a la cola (sin http_status no cuenta como envío).
    await llamar(o.rpc, "vf_lote_resultado", {
      p_token: o.token,
      p: { ...base, duracion_ms: e instanceof ErrorTransporte ? e.ms : null, peticion_xml: peticion, error: msg, xmls },
    });
    return { ...resumen, error: msg };
  }
}

/** Procesa lotes hasta vaciar la cola, agotar el presupuesto de tiempo o el máximo de lotes. */
export async function procesarCola(o: OpcionesCola): Promise<ResumenLote[]> {
  const fin = Date.now() + (o.presupuestoMs ?? 20_000);
  const hechos: ResumenLote[] = [];
  for (let i = 0; i < (o.maxLotes ?? 5) && Date.now() < fin; i++) {
    const lote = await llamar<Lote | null>(o.rpc, "vf_lote_tomar", { p_token: o.token, p_empresa: o.empresaId ?? null });
    if (!lote || !lote.registros?.length) break;
    hechos.push(await procesarLote(lote, { ...o, timeoutMs: Math.max(3_000, Math.min(o.timeoutMs ?? 20_000, fin - Date.now())) }));
  }
  return hechos;
}
