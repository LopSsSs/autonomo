/**
 * Salida estructurada de la API de Claude para tickets y facturas: esquema JSON (enviado en
 * `output_config.format`), validación con zod y conversión a los tipos del módulo. Funciones puras.
 */
import { z } from "zod";
import { r2 } from "@/lib/utils";
import { normalizarNif, parseTicket, validarNif } from "./parse-ticket";
import {
  CATEGORIAS_GASTO, METODOS_PAGO, TIPOS_IVA,
  type DesgloseIva, type TicketParseado, type TipoIva, type TipoRetencion,
} from "./tipos";

/* ----------------------------- Esquema JSON para la API ----------------------------- */

const nulable = (s: Record<string, unknown>) => ({ anyOf: [s, { type: "null" }] });

export const ESQUEMA_GASTO = {
  type: "object",
  additionalProperties: false,
  required: [
    "proveedor", "nif_proveedor", "nif_receptor", "fecha", "numero_factura", "desglose_iva", "retencion_irpf",
    "retencion_pct", "total", "categoria", "metodo_pago", "es_factura_completa", "confianza", "avisos",
  ],
  properties: {
    proveedor: nulable({ type: "string" }),
    nif_proveedor: nulable({ type: "string" }),
    nif_receptor: nulable({ type: "string" }),
    fecha: nulable({ type: "string" }),
    numero_factura: nulable({ type: "string" }),
    desglose_iva: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["iva_pct", "base", "cuota"],
        properties: { iva_pct: { type: "integer", enum: [...TIPOS_IVA] }, base: { type: "number" }, cuota: { type: "number" } },
      },
    },
    retencion_irpf: nulable({ type: "number" }),
    retencion_pct: nulable({ type: "number" }),
    total: nulable({ type: "number" }),
    categoria: { type: "string", enum: [...CATEGORIAS_GASTO] },
    metodo_pago: nulable({ type: "string", enum: [...METODOS_PAGO] }),
    es_factura_completa: { type: "boolean" },
    confianza: { type: "number" },
    avisos: { type: "array", items: { type: "string" } },
  },
} as const;

export const PROMPT_EXTRACCION = [
  "Eres un asistente de contabilidad para autónomos y pymes de España. Lee el ticket o factura adjunto y extrae los datos del GASTO.",
  "Reglas: importes en euros como número (punto decimal), sin símbolos. Fecha en formato YYYY-MM-DD (fecha de emisión).",
  "desglose_iva: una fila por tipo de IVA (solo 21, 10, 4 o 0) con su base imponible y su cuota; si el documento no desglosa, calcúlalo a partir del total y del tipo indicado.",
  "total = base + IVA (antes de restar retenciones). retencion_irpf = importe retenido (0 o null si no hay).",
  "nif_proveedor = NIF/CIF del emisor; nif_receptor = NIF/CIF del cliente destinatario si aparece (null si no).",
  "es_factura_completa = true solo si es una factura (no un ticket simplificado) con datos del destinatario.",
  "Si un dato no se ve con claridad, pon null y añade un aviso breve en español en 'avisos'. No inventes datos. confianza entre 0 y 1.",
].join("\n");

/* ----------------------------- Validación y conversión ----------------------------- */

const num = z.number().finite();
const esquemaZod = z.object({
  proveedor: z.string().nullable(),
  nif_proveedor: z.string().nullable(),
  nif_receptor: z.string().nullable(),
  fecha: z.string().nullable(),
  numero_factura: z.string().nullable(),
  desglose_iva: z.array(z.object({ iva_pct: z.number(), base: num, cuota: num })),
  retencion_irpf: num.nullable(),
  retencion_pct: num.nullable(),
  total: num.nullable(),
  categoria: z.enum(CATEGORIAS_GASTO),
  metodo_pago: z.enum(METODOS_PAGO).nullable(),
  es_factura_completa: z.boolean(),
  confianza: num,
  avisos: z.array(z.string()),
});
export type SalidaClaude = z.infer<typeof esquemaZod>;

export function validarSalidaClaude(bruto: unknown): SalidaClaude | null {
  const r = esquemaZod.safeParse(bruto);
  return r.success ? r.data : null;
}

const esTipoIva = (n: number): n is TipoIva => (TIPOS_IVA as readonly number[]).includes(n);

/** Campos de `TicketParseado` que ha rellenado el modelo, más el NIF receptor y si dice que es factura completa. */
export type EstructuradoTicket = Partial<TicketParseado> & { nif_receptor: string | null; es_factura_completa: boolean };

export function salidaATicket(s: SalidaClaude): EstructuradoTicket {
  const desglose: DesgloseIva[] = s.desglose_iva
    .filter((d) => esTipoIva(d.iva_pct))
    .map((d) => ({ iva_pct: d.iva_pct as TipoIva, base: r2(d.base), cuota: r2(d.cuota) }));
  const principal = desglose.length ? [...desglose].sort((a, b) => b.base - a.base)[0]!.iva_pct : null;
  const retencion = s.retencion_irpf && s.retencion_irpf > 0 ? r2(s.retencion_irpf) : null;
  const fechaOk = s.fecha && /^\d{4}-\d{2}-\d{2}$/.test(s.fecha) ? s.fecha : null;
  const nif = s.nif_proveedor ? normalizarNif(s.nif_proveedor) : null;
  return {
    proveedor: s.proveedor?.trim() || null,
    nif_proveedor: nif || null,
    fecha: fechaOk,
    numero_factura: s.numero_factura?.trim() || null,
    desglose_iva: desglose,
    base_imponible: desglose.length ? r2(desglose.reduce((a, d) => a + d.base, 0)) : null,
    cuota_iva: desglose.length ? r2(desglose.reduce((a, d) => a + d.cuota, 0)) : null,
    tipo_iva: principal,
    retencion_irpf: retencion,
    retencion_pct: s.retencion_pct,
    total: s.total !== null ? r2(s.total) : null,
    categoria: s.categoria,
    metodo_pago: s.metodo_pago,
    confianza: Math.max(0, Math.min(1, s.confianza)),
    avisos: s.avisos,
    nif_receptor: s.nif_receptor ? normalizarNif(s.nif_receptor) || null : null,
    es_factura_completa: s.es_factura_completa,
  };
}

/**
 * Combina el resultado estructurado de Claude con un análisis base (de texto o vacío): lo que Claude
 * ha rellenado manda; el resto se conserva. Factura completa solo si el NIF receptor coincide con el de
 * la empresa; si no, ticket simplificado (la BD lo fuerza igualmente).
 */
export function fusionarEstructurado(
  base: TicketParseado,
  est: EstructuradoTicket,
  nifEmpresa?: string | null,
): TicketParseado {
  const { nif_receptor, es_factura_completa, ...resto } = est;
  const out: TicketParseado = { ...base };
  for (const [clave, valor] of Object.entries(resto) as [keyof TicketParseado, unknown][]) {
    if (valor === null || valor === undefined) continue;
    if (Array.isArray(valor) && valor.length === 0) continue;
    (out as unknown as Record<string, unknown>)[clave] = valor;
  }
  const propio = normalizarNif(nifEmpresa);
  const receptorOk = propio !== "" && !!nif_receptor && normalizarNif(nif_receptor) === propio;
  out.nif_receptor_presente = receptorOk;
  out.tipo_documento = receptorOk && es_factura_completa ? "factura_completa" : "ticket_simplificado";
  if (receptorOk && !es_factura_completa) out.nif_receptor_presente = true; // figura su NIF aunque lo llame ticket
  const tipoRet: TipoRetencion =
    out.retencion_irpf && out.retencion_irpf > 0 ? (out.categoria === "alquiler" ? "alquiler" : "profesional") : "ninguna";
  out.tipo_retencion = tipoRet;
  out.nif_proveedor_valido = out.nif_proveedor !== null && validarNif(out.nif_proveedor).valido;
  if (out.nif_proveedor !== null && !out.nif_proveedor_valido) {
    out.avisos = [...out.avisos, "El NIF del proveedor no supera la validación del dígito de control: revísalo"];
  }
  return out;
}

/** Base vacía para fusionar cuando no hay texto (por ejemplo, un PDF leído solo por la API). */
export function parseoVacio(nifEmpresa?: string | null): TicketParseado {
  const p = parseTicket("", { nifEmpresa });
  return { ...p, avisos: [], confianza: 0 };
}
