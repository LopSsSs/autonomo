/**
 * Generación del XML oficial de VERI*FACTU (RegFactuSistemaFacturacion, esquemas tikeV1.0 de la AEAT).
 * Orden y nombres de elementos según SuministroLR.xsd / SuministroInformacion.xsd y los ejemplos de la
 * «Descripción de los servicios web» v1.0.3. Antes de devolver nada se comprueban las restricciones de
 * los tipos simples del esquema (longitudes, patrones y enumeraciones): un XML que no las cumple no se envía.
 * Los tests validan además el resultado contra los XSD oficiales (tests/verifactu/xsd.test.ts).
 */

export const NS_LR =
  "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd";
export const NS_SF =
  "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd";
export const NS_CONSULTA =
  "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/ConsultaLR.xsd";
const NS_SOAP = "http://schemas.xmlsoap.org/soap/envelope/";

/* ─────────────── Tipos de entrada (lo que devuelve vf_lote_tomar) ─────────────── */
export type RegistroBD = {
  id: string;
  tipo: "alta" | "anulacion";
  seq: number;
  id_emisor: string;
  num_serie: string;
  fecha_expedicion: string; // DD-MM-AAAA
  tipo_factura: string | null;
  cuota_total: string | null;
  importe_total: string | null;
  subsanacion: "S" | "N" | null;
  rechazo_previo: "S" | "N" | "X" | null;
  sin_registro_previo: "S" | "N" | null;
  prev_id_emisor: string | null;
  prev_num_serie: string | null;
  prev_fecha_expedicion: string | null;
  huella_anterior: string | null;
  fecha_hora_huso: string;
  huella: string;
  motivo: string | null;
  xml: string | null;
};
export type LineaBD = {
  concepto: string;
  base: number;
  iva_pct: number | null;
  cuota_iva: number;
  exento: boolean;
  tipo_operacion: "general" | "exento" | "intracomunitaria_roi" | "inversion_sujeto_pasivo" | "no_sujeto";
  recargo_eq_pct: number | null;
  cuota_recargo: number | null;
};
export type DocumentoBD = {
  tipo: "factura" | "rectificativa";
  receptor_nif: string | null;
  receptor_nombre: string | null;
  emisor_nombre: string | null;
  motivo_rectificacion: string | null;
  notas: string | null;
  pais_receptor: string | null;
  /** Factura simplificada (F2) o rectificativa de una simplificada (R5): sin bloque Destinatarios. */
  es_simplificada?: boolean | null;
  /** Rectificativa por sustitución (S, con ImporteRectificacion) o por diferencias (I). Por defecto I. */
  tipo_rectificativa?: "S" | "I" | null;
  /** base/cuota/recargo de la factura rectificada: obligatorios en las rectificativas por sustitución (S). */
  rectificada: { nif: string; numero: string; fecha: string; base?: number | string | null; cuota?: number | string | null; recargo?: number | string | null } | null;
};
export type ElementoLote = { registro: RegistroBD; documento: DocumentoBD; lineas: LineaBD[] };
export type SistemaInformatico = {
  nombreRazon: string; // productor del software
  nif: string;
  nombreSistema: string; // ≤ 30
  idSistema: string; // ≤ 2
  version: string; // ≤ 50
  numeroInstalacion: string; // ≤ 100
  soloVerifactu: "S" | "N";
  multiOT: "S" | "N";
  indicadorMultiplesOT: "S" | "N";
};
export type Obligado = { nif: string; nombre: string };

export class ErrorValidacionXml extends Error {
  constructor(public readonly problemas: string[]) {
    super("El registro no cumple el esquema de la AEAT: " + problemas.join("; "));
    this.name = "ErrorValidacionXml";
  }
}

/* ─────────────── Utilidades ─────────────── */
export function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
/** Elimina caracteres de control no admitidos por XML 1.0 y normaliza espacios. */
function limpio(v: string | null | undefined): string {
  return (v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/\s+/g, " ").trim();
}
function recorta(v: string, max: number): string {
  return [...v].slice(0, max).join("").trim();
}
export const imp = (n: number) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
const nifNorm = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const e = (ns: string, nombre: string, contenido: string) => `<${ns}:${nombre}>${contenido}</${ns}:${nombre}>`;
const t = (nombre: string, valor: string) => e("sf", nombre, esc(valor));

/**
 * Patrones VIES/AEAT de NIF-IVA comunitario indexados por CodigoPais ISO-3166-1 alpha-2 (CountryType2 del XSD).
 * - Grecia usa CodigoPais ISO «GR» pero prefijo NIF-IVA «EL».
 * - Irlanda del Norte (Protocolo IE/NI) usa CodigoPais ISO «GB» y prefijo NIF-IVA «XI».
 * - España («ES») va por el elemento <sf:NIF>, nunca por <sf:IDOtro>.
 */
const PATRON_NIF_IVA: Record<string, RegExp> = {
  AT: /^ATU\d{8}$/,
  BE: /^BE[01]\d{9}$/,
  BG: /^BG\d{9,10}$/,
  CY: /^CY\d{8}[A-Z]$/,
  CZ: /^CZ\d{8,10}$/,
  DE: /^DE\d{9}$/,
  DK: /^DK\d{8}$/,
  EE: /^EE\d{9}$/,
  FI: /^FI\d{8}$/,
  FR: /^FR[A-Z0-9]{2}\d{9}$/,
  GB: /^XI(\d{9}|\d{12}|(GD|HA)\d{3})$/,
  GR: /^EL\d{9}$/,
  HR: /^HR\d{11}$/,
  HU: /^HU\d{8}$/,
  IE: /^IE(\d{7}[A-Z]{1,2}|\d[A-Z0-9]\d{5}[A-Z])$/,
  IT: /^IT\d{11}$/,
  LT: /^LT(\d{9}|\d{12})$/,
  LU: /^LU\d{8}$/,
  LV: /^LV\d{11}$/,
  MT: /^MT\d{8}$/,
  NL: /^NL\d{9}B\d{2}$/,
  PL: /^PL\d{10}$/,
  PT: /^PT\d{9}$/,
  RO: /^RO\d{2,10}$/,
  SE: /^SE\d{12}$/,
  SI: /^SI\d{8}$/,
  SK: /^SK\d{10}$/,
};

/** Normaliza códigos de prefijo IVA no presentes en CountryType2 (EL → GR, XI → GB) al código ISO-2 del XSD. */
export function normalizarCodigoPais(pais: string | null | undefined): string {
  const p = (pais ?? "ES").toUpperCase().trim() || "ES";
  if (p === "EL") return "GR";
  if (p === "XI") return "GB";
  return p;
}

/** Comprueba si el identificador (ya normalizado o en bruto) es un NIF-IVA comunitario válido para el país ISO dado. */
export function esNifIvaComunitario(paisIso: string, id: string | null | undefined): boolean {
  const patron = PATRON_NIF_IVA[normalizarCodigoPais(paisIso)];
  return !!patron && patron.test(nifNorm(id));
}

/**
 * Resuelve los campos de <sf:IDOtro> para destinatarios extranjeros:
 * - CodigoPais siempre en ISO-2 (CountryType2: GR para Grecia, GB para Irlanda del Norte).
 * - IDType = «02» (NIF-IVA) solo si el identificador es un NIF-IVA comunitario válido con su prefijo de país.
 * - En caso contrario, IDType = «04» (documento oficial de identificación expedido por el país de residencia).
 */
export function resolverIdOtro(
  paisReceptor: string | null | undefined,
  idBruto: string | null | undefined,
): { codigoPais: string; idType: "02" | "04"; id: string } {
  const codigoPais = normalizarCodigoPais(paisReceptor);
  const id = nifNorm(idBruto);
  const idType = esNifIvaComunitario(codigoPais, id) ? "02" : "04";
  return { codigoPais, idType, id };
}

/* ─────────────── Restricciones de tipos simples del XSD ─────────────── */
const RE = {
  nif: /^[A-Z0-9]{9}$/,
  pais: /^[A-Z]{2}$/,
  fecha: /^\d{2}-\d{2}-\d{4}$/,
  importe: /^(\+|-)?\d{1,12}(\.\d{0,2})?$/,
  tipo: /^\d{1,3}(\.\d{0,2})?$/,
  huella: /^[0-9A-F]{64}$/,
  fechaHora: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/,
  ascii: /^[\x20-\x7E]+$/,
};
function comprobar(p: string[], cond: boolean, msg: string) {
  if (!cond) p.push(msg);
}

/* ─────────────── Desglose (DetalleDesglose, máx. 12) ─────────────── */
export type Detalle = {
  calif?: "S1" | "S2" | "N1" | "N2";
  exenta?: "E1";
  tipo?: number;
  base: number;
  cuota: number;
  tipoRE?: number;
  cuotaRE: number;
};
/**
 * Correspondencia entre el tipo de operación de la línea y la calificación de la AEAT:
 *  general → S1 (sujeta y no exenta) · inversion_sujeto_pasivo → S2 · no_sujeto → N1 (arts. 7, 14 y otros)
 *  intracomunitaria_roi → N2 (no sujeta por reglas de localización: servicios a empresarios de la UE)
 *  exento / línea exenta → E1 (exenta por el art. 20 LIVA).
 * Supuesto documentado en docs/VERIFACTU_DECLARACION_RESPONSABLE.md: la app no distingue otras causas de exención.
 */
export function desglose(lineas: LineaBD[]): Detalle[] {
  const grupos = new Map<string, Detalle>();
  for (const l of lineas) {
    let d: Omit<Detalle, "base" | "cuota" | "cuotaRE">;
    if (l.tipo_operacion === "exento" || l.exento) d = { exenta: "E1" };
    else if (l.tipo_operacion === "intracomunitaria_roi") d = { calif: "N2" };
    else if (l.tipo_operacion === "no_sujeto") d = { calif: "N1" };
    else if (l.tipo_operacion === "inversion_sujeto_pasivo") d = { calif: "S2", tipo: 0 };
    else d = { calif: "S1", tipo: Number(l.iva_pct ?? 0), ...(Number(l.recargo_eq_pct) > 0 ? { tipoRE: Number(l.recargo_eq_pct) } : {}) };
    const k = JSON.stringify(d);
    const g = grupos.get(k) ?? { ...d, base: 0, cuota: 0, cuotaRE: 0 };
    g.base += Number(l.base) || 0;
    if (d.calif === "S1") {
      g.cuota += Number(l.cuota_iva) || 0;
      g.cuotaRE += Number(l.cuota_recargo) || 0;
    }
    grupos.set(k, g);
  }
  return [...grupos.values()];
}

function xmlDetalle(d: Detalle): string {
  let x = t("Impuesto", "01") + t("ClaveRegimen", "01");
  x += d.exenta ? t("OperacionExenta", d.exenta) : t("CalificacionOperacion", d.calif!);
  const sujeta = d.calif === "S1" || d.calif === "S2";
  if (sujeta) x += t("TipoImpositivo", imp(d.tipo ?? 0));
  x += t("BaseImponibleOimporteNoSujeto", imp(d.base));
  if (sujeta) x += t("CuotaRepercutida", imp(d.cuota));
  if (d.calif === "S1" && d.tipoRE) x += t("TipoRecargoEquivalencia", imp(d.tipoRE)) + t("CuotaRecargoEquivalencia", imp(d.cuotaRE));
  return e("sf", "DetalleDesglose", x);
}

function xmlSistema(s: SistemaInformatico): string {
  return e(
    "sf",
    "SistemaInformatico",
    t("NombreRazon", s.nombreRazon) +
      t("NIF", s.nif) +
      t("NombreSistemaInformatico", s.nombreSistema) +
      t("IdSistemaInformatico", s.idSistema) +
      t("Version", s.version) +
      t("NumeroInstalacion", s.numeroInstalacion) +
      t("TipoUsoPosibleSoloVerifactu", s.soloVerifactu) +
      t("TipoUsoPosibleMultiOT", s.multiOT) +
      t("IndicadorMultiplesOT", s.indicadorMultiplesOT),
  );
}

function xmlEncadenamiento(r: RegistroBD): string {
  if (!r.huella_anterior) return e("sf", "Encadenamiento", t("PrimerRegistro", "S"));
  return e(
    "sf",
    "Encadenamiento",
    e(
      "sf",
      "RegistroAnterior",
      t("IDEmisorFactura", r.prev_id_emisor ?? "") +
        t("NumSerieFactura", r.prev_num_serie ?? "") +
        t("FechaExpedicionFactura", r.prev_fecha_expedicion ?? "") +
        t("Huella", r.huella_anterior),
    ),
  );
}

function descripcionOperacion(el: ElementoLote): string {
  const base =
    el.documento.tipo === "rectificativa" && limpio(el.documento.motivo_rectificacion)
      ? "Rectificación: " + limpio(el.documento.motivo_rectificacion)
      : el.lineas.map((l) => limpio(l.concepto)).filter(Boolean).join("; ");
  return recorta(base || "Prestación de servicios", 500);
}

function comprobarSistema(p: string[], s: SistemaInformatico) {
  comprobar(p, limpio(s.nombreRazon).length > 0 && [...s.nombreRazon].length <= 120, "SistemaInformatico.NombreRazon (1-120)");
  comprobar(p, RE.nif.test(s.nif), "SistemaInformatico.NIF del productor (9 caracteres)");
  comprobar(p, s.nombreSistema.length >= 1 && s.nombreSistema.length <= 30, "NombreSistemaInformatico (1-30)");
  comprobar(p, s.idSistema.length >= 1 && s.idSistema.length <= 2, "IdSistemaInformatico (1-2)");
  comprobar(p, s.version.length >= 1 && s.version.length <= 50, "Version (1-50)");
  comprobar(p, s.numeroInstalacion.length >= 1 && s.numeroInstalacion.length <= 100, "NumeroInstalacion (1-100)");
}

function comprobarComun(p: string[], r: RegistroBD) {
  const k = `registro ${r.num_serie}`;
  comprobar(p, RE.nif.test(r.id_emisor), `${k}: NIF del emisor`);
  comprobar(p, r.num_serie.length >= 1 && r.num_serie.length <= 60 && RE.ascii.test(r.num_serie), `${k}: NumSerieFactura (1-60 ASCII)`);
  comprobar(p, RE.fecha.test(r.fecha_expedicion), `${k}: FechaExpedicionFactura`);
  comprobar(p, RE.fechaHora.test(r.fecha_hora_huso), `${k}: FechaHoraHusoGenRegistro`);
  comprobar(p, RE.huella.test(r.huella), `${k}: Huella`);
  if (r.huella_anterior) {
    comprobar(p, RE.huella.test(r.huella_anterior), `${k}: Huella anterior`);
    comprobar(p, RE.nif.test(r.prev_id_emisor ?? ""), `${k}: NIF del registro anterior`);
    comprobar(p, (r.prev_num_serie ?? "").length >= 1, `${k}: número del registro anterior`);
    comprobar(p, RE.fecha.test(r.prev_fecha_expedicion ?? ""), `${k}: fecha del registro anterior`);
  }
}

/* ─────────────── RegistroAlta ─────────────── */
export function xmlRegistroAlta(el: ElementoLote, sis: SistemaInformatico): string {
  const r = el.registro;
  const d = el.documento;
  const p: string[] = [];
  comprobarComun(p, r);
  comprobarSistema(p, sis);
  const tipoFac = r.tipo_factura ?? "";
  comprobar(p, tipoFac === "F1" || tipoFac === "F2" || tipoFac === "R1" || tipoFac === "R5", `TipoFactura ${tipoFac} no soportado`);
  const esRect = tipoFac === "R1" || tipoFac === "R5";
  const sinDestinatario = tipoFac === "F2" || tipoFac === "R5";
  const tipoRect = d.tipo_rectificativa === "S" ? "S" : "I";
  comprobar(p, RE.importe.test(r.cuota_total ?? ""), "CuotaTotal");
  comprobar(p, RE.importe.test(r.importe_total ?? ""), "ImporteTotal");
  const emisorNombre = recorta(limpio(d.emisor_nombre), 120);
  comprobar(p, emisorNombre.length > 0, "NombreRazonEmisor");
  const destNombre = recorta(limpio(d.receptor_nombre), 120);
  const pais = normalizarCodigoPais(d.pais_receptor);
  const destId = nifNorm(d.receptor_nif);
  if (!sinDestinatario) {
    comprobar(p, destNombre.length > 0, "Nombre del destinatario");
    if (pais === "ES") {
      comprobar(p, RE.nif.test(destId), "NIF del destinatario (9 caracteres)");
    } else {
      comprobar(p, RE.pais.test(pais), "Código de país ISO-2 del destinatario");
      comprobar(p, destId.length >= 1 && destId.length <= 20, "Identificación del destinatario extranjero (1-20)");
    }
  }
  const dets = desglose(el.lineas);
  comprobar(p, dets.length >= 1 && dets.length <= 12, "Desglose: entre 1 y 12 detalles");
  for (const x of dets) {
    comprobar(p, RE.importe.test(imp(x.base)), "BaseImponible fuera de rango");
    if (x.tipo !== undefined) comprobar(p, RE.tipo.test(imp(x.tipo)), "TipoImpositivo");
  }
  if (esRect) {
    comprobar(p, !!d.rectificada, "Falta la factura rectificada");
    if (d.rectificada) {
      comprobar(p, RE.nif.test(nifNorm(d.rectificada.nif)), "NIF de la factura rectificada");
      comprobar(p, RE.fecha.test(d.rectificada.fecha), "Fecha de la factura rectificada");
      if (tipoRect === "S") {
        comprobar(p, RE.importe.test(imp(Number(d.rectificada.base))) && d.rectificada.base != null, "BaseRectificada de la factura sustituida");
        comprobar(p, RE.importe.test(imp(Number(d.rectificada.cuota))) && d.rectificada.cuota != null, "CuotaRectificada de la factura sustituida");
      }
    }
  }
  if (p.length) throw new ErrorValidacionXml(p);

  let x = t("IDVersion", "1.0");
  x += e("sf", "IDFactura", t("IDEmisorFactura", r.id_emisor) + t("NumSerieFactura", r.num_serie) + t("FechaExpedicionFactura", r.fecha_expedicion));
  x += t("NombreRazonEmisor", emisorNombre);
  if (r.subsanacion) x += t("Subsanacion", r.subsanacion);
  if (r.rechazo_previo) x += t("RechazoPrevio", r.rechazo_previo);
  x += t("TipoFactura", tipoFac);
  if (esRect && d.rectificada) {
    x += t("TipoRectificativa", tipoRect);
    x += e(
      "sf",
      "FacturasRectificadas",
      e(
        "sf",
        "IDFacturaRectificada",
        t("IDEmisorFactura", nifNorm(d.rectificada.nif)) + t("NumSerieFactura", d.rectificada.numero) + t("FechaExpedicionFactura", d.rectificada.fecha),
      ),
    );
    if (tipoRect === "S") {
      // DesgloseRectificacionType (XSD oficial): base y cuota de la factura sustituida; recargo solo si lo hubo.
      const rec = Number(d.rectificada.recargo ?? 0);
      x += e(
        "sf",
        "ImporteRectificacion",
        t("BaseRectificada", imp(Number(d.rectificada.base))) +
          t("CuotaRectificada", imp(Number(d.rectificada.cuota))) +
          (rec !== 0 ? t("CuotaRecargoRectificado", imp(rec)) : ""),
      );
    }
  }
  x += t("DescripcionOperacion", descripcionOperacion(el));
  const otro = pais === "ES" ? null : resolverIdOtro(pais, destId);
  const idDest =
    pais === "ES"
      ? t("NIF", destId)
      : e("sf", "IDOtro", t("CodigoPais", otro!.codigoPais) + t("IDType", otro!.idType) + t("ID", otro!.id));
  // F2/R5 (simplificadas): sin bloque Destinatarios.
  if (!sinDestinatario) x += e("sf", "Destinatarios", e("sf", "IDDestinatario", t("NombreRazon", destNombre) + idDest));
  x += e("sf", "Desglose", dets.map(xmlDetalle).join(""));
  x += t("CuotaTotal", r.cuota_total!);
  x += t("ImporteTotal", r.importe_total!);
  x += xmlEncadenamiento(r);
  x += xmlSistema(sis);
  x += t("FechaHoraHusoGenRegistro", r.fecha_hora_huso);
  x += t("TipoHuella", "01");
  x += t("Huella", r.huella);
  return e("sf", "RegistroAlta", x);
}

/* ─────────────── RegistroAnulacion ─────────────── */
export function xmlRegistroAnulacion(el: ElementoLote, sis: SistemaInformatico): string {
  const r = el.registro;
  const p: string[] = [];
  comprobarComun(p, r);
  comprobarSistema(p, sis);
  if (p.length) throw new ErrorValidacionXml(p);
  let x = t("IDVersion", "1.0");
  x += e(
    "sf",
    "IDFactura",
    t("IDEmisorFacturaAnulada", r.id_emisor) + t("NumSerieFacturaAnulada", r.num_serie) + t("FechaExpedicionFacturaAnulada", r.fecha_expedicion),
  );
  if (r.sin_registro_previo) x += t("SinRegistroPrevio", r.sin_registro_previo);
  if (r.rechazo_previo) x += t("RechazoPrevio", r.rechazo_previo);
  x += xmlEncadenamiento(r);
  x += xmlSistema(sis);
  x += t("FechaHoraHusoGenRegistro", r.fecha_hora_huso);
  x += t("TipoHuella", "01");
  x += t("Huella", r.huella);
  return e("sf", "RegistroAnulacion", x);
}

export function xmlRegistro(el: ElementoLote, sis: SistemaInformatico): string {
  return el.registro.tipo === "alta" ? xmlRegistroAlta(el, sis) : xmlRegistroAnulacion(el, sis);
}

/* ─────────────── Mensajes completos ─────────────── */
function cabeceraObligado(o: Obligado): string {
  const p: string[] = [];
  const nombre = recorta(limpio(o.nombre), 120);
  comprobar(p, RE.nif.test(o.nif), "NIF del obligado a emitir");
  comprobar(p, nombre.length > 0, "Nombre del obligado (1-120)");
  if (p.length) throw new ErrorValidacionXml(p);
  return e("sf", "ObligadoEmision", t("NombreRazon", nombre) + t("NIF", o.nif));
}

/** Cuerpo RegFactuSistemaFacturacion con los registros ya serializados (1 a 1000). */
export function xmlRegFactu(obligado: Obligado, registrosXml: string[]): string {
  if (registrosXml.length < 1 || registrosXml.length > 1000) throw new ErrorValidacionXml(["Un envío lleva entre 1 y 1000 registros"]);
  return (
    `<lr:RegFactuSistemaFacturacion xmlns:lr="${NS_LR}" xmlns:sf="${NS_SF}">` +
    e("lr", "Cabecera", cabeceraObligado(obligado)) +
    registrosXml.map((x) => e("lr", "RegistroFactura", x)).join("") +
    `</lr:RegFactuSistemaFacturacion>`
  );
}

/** Consulta de los registros de un mes (solo lectura): sirve para comprobar certificado y conexión sin enviar nada. */
export function xmlConsulta(obligado: Obligado, ejercicio: number, mes: number): string {
  return (
    `<con:ConsultaFactuSistemaFacturacion xmlns:con="${NS_CONSULTA}" xmlns:sf="${NS_SF}">` +
    e("con", "Cabecera", t("IDVersion", "1.0") + cabeceraObligado(obligado)) +
    e("con", "FiltroConsulta", e("con", "PeriodoImputacion", t("Ejercicio", String(ejercicio)) + t("Periodo", String(mes).padStart(2, "0")))) +
    `</con:ConsultaFactuSistemaFacturacion>`
  );
}

export function sobreSoap(cuerpo: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="${NS_SOAP}"><soapenv:Header/><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;
}
