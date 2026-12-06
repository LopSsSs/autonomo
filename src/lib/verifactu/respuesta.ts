/**
 * Lectura de la respuesta de la AEAT (RespuestaSuministro.xsd · RespuestaRegFactuSistemaFacturacion) y de los
 * SOAP Fault. Se busca por nombre local de elemento: el prefijo de espacio de nombres lo elige el servidor.
 */

export type EstadoRegistroAeat = "Correcto" | "AceptadoConErrores" | "Incorrecto";
export type LineaRespuesta = {
  numSerie: string;
  fecha: string;
  operacion: "Alta" | "Anulacion";
  estado: EstadoRegistroAeat;
  codigo: string | null;
  descripcion: string | null;
  duplicado: { idPeticion: string | null; estado: string | null; codigo: string | null; descripcion: string | null } | null;
};
export type RespuestaAeat =
  | { tipo: "respuesta"; csv: string | null; tiempoEspera: number | null; estadoEnvio: string | null; lineas: LineaRespuesta[] }
  | { tipo: "fault"; codigo: string | null; mensaje: string }
  | { tipo: "desconocida"; mensaje: string };

/** Carácter de una referencia numérica; fuera del rango Unicode (o un sustituto) queda como U+FFFD en vez de lanzar. */
function caracter(cp: number): string {
  return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "�";
}

function desescapar(v: string): string {
  return v
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]{1,8});/gi, (_, h: string) => caracter(parseInt(h, 16)))
    .replace(/&#(\d{1,10});/g, (_, d: string) => caracter(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
const patron = (nombre: string, g = "") =>
  new RegExp(`<(?:[\\w.-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${nombre}>`, g);

/** Contenido del primer elemento con ese nombre local (sin importar el prefijo). */
export function valor(xml: string, nombre: string): string | null {
  const m = patron(nombre).exec(xml);
  return m ? desescapar(m[1].trim()) : null;
}
function bloques(xml: string, nombre: string): string[] {
  return [...xml.matchAll(patron(nombre, "g"))].map((m) => m[1]);
}

export function leerRespuesta(xml: string): RespuestaAeat {
  // La AEAT nunca envía DTD: una respuesta con <!DOCTYPE o <!ENTITY se descarta (defensa en profundidad frente a XXE;
  // este lector no expande entidades externas en ningún caso).
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return { tipo: "desconocida", mensaje: "Respuesta con DTD rechazada" };
  if (/<(?:[\w.-]+:)?Fault[\s>]/.test(xml)) {
    return { tipo: "fault", codigo: valor(xml, "faultcode"), mensaje: valor(xml, "faultstring") ?? "Error SOAP sin descripción" };
  }
  if (!/RespuestaRegFactuSistemaFacturacion/.test(xml)) {
    return { tipo: "desconocida", mensaje: xml.replace(/\s+/g, " ").slice(0, 300) };
  }
  // La cabecera también contiene elementos con nombres repetidos: los datos generales se leen fuera de RespuestaLinea.
  const general = xml.replace(patron("RespuestaLinea", "g"), "");
  const t = valor(general, "TiempoEsperaEnvio");
  const lineas: LineaRespuesta[] = bloques(xml, "RespuestaLinea").map((b) => {
    const dup = bloques(b, "RegistroDuplicado")[0];
    const sinDup = dup ? b.replace(dup, "") : b;
    const idf = bloques(b, "IDFactura")[0] ?? "";
    return {
      numSerie: valor(idf, "NumSerieFactura") ?? valor(idf, "NumSerieFacturaAnulada") ?? "",
      fecha: valor(idf, "FechaExpedicionFactura") ?? valor(idf, "FechaExpedicionFacturaAnulada") ?? "",
      operacion: (valor(b, "TipoOperacion") as "Alta" | "Anulacion" | null) ?? "Alta",
      estado: (valor(sinDup, "EstadoRegistro") as EstadoRegistroAeat | null) ?? "Incorrecto",
      codigo: valor(sinDup, "CodigoErrorRegistro"),
      descripcion: valor(sinDup, "DescripcionErrorRegistro"),
      duplicado: dup
        ? {
            idPeticion: valor(dup, "IdPeticionRegistroDuplicado"),
            estado: valor(dup, "EstadoRegistroDuplicado"),
            codigo: valor(dup, "CodigoErrorRegistro"),
            descripcion: valor(dup, "DescripcionErrorRegistro"),
          }
        : null,
    };
  });
  return {
    tipo: "respuesta",
    csv: valor(general, "CSV"),
    tiempoEspera: t && /^\d+$/.test(t) ? Number(t) : null,
    estadoEnvio: valor(general, "EstadoEnvio"),
    lineas,
  };
}

export type EstadoInterno = "aceptado" | "aceptado_con_errores" | "rechazado";

/**
 * Estado interno de un registro a partir de su línea de respuesta.
 * Un «duplicado» (código 3000) significa que la AEAT ya tiene ese registro (p. ej. un reintento tras un corte
 * en el que la primera petición sí llegó): se toma el estado del registro que ya consta en la AEAT.
 */
export function estadoInterno(l: LineaRespuesta): { estado: EstadoInterno; codigo: string | null; descripcion: string | null } {
  if (l.duplicado && l.duplicado.estado) {
    const ya = l.duplicado.estado;
    const pet = l.duplicado.idPeticion ? `, petición ${l.duplicado.idPeticion}` : "";
    const extra = l.duplicado.descripcion ? `: ${l.duplicado.descripcion}` : "";
    if (ya === "Correcta") {
      return {
        estado: "aceptado",
        codigo: null,
        descripcion: `Ya constaba en la AEAT (${ya}${pet})${extra}`,
      };
    }
    if (ya === "AceptadaConErrores") {
      return {
        estado: "aceptado_con_errores",
        codigo: l.duplicado.codigo ?? l.codigo,
        descripcion: `Ya constaba en la AEAT (${ya}${pet})${extra}`,
      };
    }
    const descripcion =
      ya === "Anulada"
        ? `El registro ya consta como anulado en la AEAT${l.duplicado.idPeticion ? ` (petición ${l.duplicado.idPeticion})` : ""}${extra}`
        : `Registro duplicado en la AEAT con estado no válido (${ya}${pet})${extra}`;
    return {
      estado: "rechazado",
      codigo: l.duplicado.codigo ?? l.codigo,
      descripcion,
    };
  }
  if (l.estado === "Correcto") return { estado: "aceptado", codigo: null, descripcion: null };
  if (l.estado === "AceptadoConErrores") return { estado: "aceptado_con_errores", codigo: l.codigo, descripcion: l.descripcion };
  return { estado: "rechazado", codigo: l.codigo, descripcion: l.descripcion };
}
