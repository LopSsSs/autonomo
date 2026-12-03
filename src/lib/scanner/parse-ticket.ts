/**
 * Interpreta el texto reconocido (OCR) de un ticket o factura y extrae los campos de un gasto.
 * Función PURA: sin red, sin DOM, sin reloj implícito (se puede inyectar `hoy`). Con tests en tests/gastos.
 */
import { r2 } from "@/lib/utils";
import type {
  CategoriaGasto, DesgloseIva, MetodoPago, TicketParseado, TipoDocumento, TipoIva, TipoRetencion,
} from "./tipos";

/* ============================ Utilidades de texto ============================ */

/** Minúsculas y sin tildes: facilita buscar palabras clave con OCR irregular. */
export function norm(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function aLineas(texto: string): string[] {
  return texto
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l) => l.length > 0);
}

/* ============================ NIF / NIE / CIF ============================ */

const LETRAS_DNI = "TRWAGMYFPDXBNJZSQVHLCKE";
const LETRAS_CIF = "JABCDEFGHI";

export function normalizarNif(s: string | null | undefined): string {
  return (s ?? "").toUpperCase().replace(/[\s.\-_]/g, "");
}

export type TipoNif = "DNI" | "NIE" | "CIF";

/** Valida formato y dígito de control de DNI, NIE y CIF. */
export function validarNif(nifBruto: string): { valido: boolean; tipo: TipoNif | null } {
  const nif = normalizarNif(nifBruto);
  let m = /^(\d{8})([A-Z])$/.exec(nif);
  if (m) {
    return { valido: LETRAS_DNI[Number(m[1]) % 23] === m[2], tipo: "DNI" };
  }
  m = /^([XYZ])(\d{7})([A-Z])$/.exec(nif);
  if (m) {
    const n = Number(String("XYZ".indexOf(m[1]!)) + m[2]);
    return { valido: LETRAS_DNI[n % 23] === m[3], tipo: "NIE" };
  }
  m = /^([ABCDEFGHJKLMNPQRSUVW])(\d{7})([0-9A-J])$/.exec(nif);
  if (m) {
    const d = m[2]!.split("").map(Number);
    const pares = d[1]! + d[3]! + d[5]!;
    let impares = 0;
    for (const i of [0, 2, 4, 6]) {
      const x = d[i]! * 2;
      impares += x > 9 ? x - 9 : x;
    }
    const control = (10 - ((pares + impares) % 10)) % 10;
    const letra = LETRAS_CIF[control]!;
    const ctrl = m[3]!;
    const inicial = m[1]!;
    let ok: boolean;
    if ("PQRSNWKLM".includes(inicial)) ok = ctrl === letra; // control siempre letra
    else if ("ABEH".includes(inicial)) ok = ctrl === String(control); // control siempre dígito
    else ok = ctrl === letra || ctrl === String(control);
    return { valido: ok, tipo: "CIF" };
  }
  return { valido: false, tipo: null };
}

const RE_NIF_TEXTO =
  /(?<![A-Z0-9])(?:([XYZ])[\s.\-]?(\d{7})[\s.\-]?([A-Z])|(\d{8})[\s.\-]?([A-Z])|([A-HJ-NP-SUVW])[\s.\-]?(\d{7})[\s.\-]?([0-9A-J]))(?![A-Z0-9])/g;

interface CandidatoNif {
  nif: string;
  valido: boolean;
  linea: number;
}

function buscarNifs(lineas: string[]): CandidatoNif[] {
  const res: CandidatoNif[] = [];
  lineas.forEach((l, i) => {
    const up = l.toUpperCase();
    for (const m of up.matchAll(RE_NIF_TEXTO)) {
      const nif = normalizarNif(m[0]);
      res.push({ nif, valido: validarNif(nif).valido, linea: i });
    }
  });
  return res;
}

/* ============================ Importes ============================ */

/** "1.234,56" | "1234,56" | "12.50" | "1,234.56" → número. */
export function parseImporte(bruto: string): number | null {
  let s = bruto.replace(/[€\s]|eur(?:os?)?/gi, "").replace(/^\+/, "");
  if (!/^-?[\d.,]+$/.test(s)) return null;
  const neg = s.startsWith("-");
  if (neg) s = s.slice(1);
  const ultimaComa = s.lastIndexOf(",");
  const ultimoPunto = s.lastIndexOf(".");
  let v: number;
  if (ultimaComa >= 0 && ultimoPunto >= 0) {
    if (ultimaComa > ultimoPunto) v = Number(s.replace(/\./g, "").replace(",", "."));
    else v = Number(s.replace(/,/g, ""));
  } else if (ultimaComa >= 0) {
    v = Number(s.replace(/,/g, "."));
  } else if (ultimoPunto >= 0) {
    // "1.234" → miles; "12.50" → decimal
    v = /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, "")) : Number(s);
  } else {
    v = Number(s);
  }
  if (!Number.isFinite(v)) return null;
  return neg ? -v : v;
}

const RE_IMPORTE =
  /(?<![\d.,])-?(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?!\d|[.,]\d)/g;

const RE_PORCENTAJE = /\d{1,2}(?:[.,]\d+)?\s*%/g;

function importesEnLinea(linea: string): number[] {
  const sinPct = linea.replace(RE_PORCENTAJE, " ");
  const res: number[] = [];
  for (const m of sinPct.matchAll(RE_IMPORTE)) {
    const v = parseImporte(m[0]);
    if (v !== null) res.push(v);
  }
  return res;
}

const cerca = (a: number, b: number, tol = 0.021) => Math.abs(a - b) <= tol;

/* ============================ Fecha ============================ */

const MESES: Record<string, number> = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
};

function isoValida(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || y < 2000) return null;
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > dias) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function anio4(a: string): number {
  const n = Number(a);
  return a.length === 2 ? 2000 + n : n;
}

const RE_FECHA_NUM = /(?<!\d)(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?!\d)/g;
const RE_FECHA_ISO = /(?<!\d)(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?!\d)/g;
const RE_FECHA_TXT =
  /(?<!\d)(\d{1,2})\s*(?:de\s+)?[-/\s]?\s*(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre|t)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\.?\s*(?:de\s+|[-/\s])?\s*(\d{4}|\d{2})(?!\d)/g;

/** Todas las fechas reconocibles de una línea (texto ya normalizado), en ISO. */
export function fechasEnTexto(lineaNorm: string): string[] {
  const res: string[] = [];
  for (const m of lineaNorm.matchAll(RE_FECHA_ISO)) {
    const f = isoValida(Number(m[1]), Number(m[2]), Number(m[3]));
    if (f) res.push(f);
  }
  for (const m of lineaNorm.matchAll(RE_FECHA_NUM)) {
    const f = isoValida(anio4(m[3]!), Number(m[2]), Number(m[1]));
    if (f) res.push(f);
  }
  for (const m of lineaNorm.matchAll(RE_FECHA_TXT)) {
    const mes = MESES[m[2]!.slice(0, 3)];
    if (!mes) continue;
    const f = isoValida(anio4(m[3]!), mes, Number(m[1]));
    if (f) res.push(f);
  }
  return res;
}

function extraerFecha(nl: string[], hoy: Date): string | null {
  const limite = new Date(hoy.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
  const cand: { f: string; etiquetada: boolean; futura: boolean }[] = [];
  nl.forEach((l, i) => {
    if (/venc|caduc|valid[oa] hasta|pagar antes|fecha limite/.test(l)) return;
    const etiqueta = /\bfecha\b|\bemision\b|\bdate\b|\bfec\.?\b/.test(l) || (i > 0 && /^fecha\b/.test(nl[i - 1]!));
    for (const f of fechasEnTexto(l)) cand.push({ f, etiquetada: etiqueta, futura: f > limite });
  });
  const validas = cand.filter((c) => !c.futura);
  const pool = validas.length ? validas : cand;
  return (pool.find((c) => c.etiquetada) ?? pool[0])?.f ?? null;
}

/* ============================ Número de factura ============================ */

function extraerNumeroFactura(lineas: string[], nifs: Set<string>): string | null {
  const re =
    /(?:n[uú]mero\s+de\s+(?:factura|ticket|documento)|n[º°o.]\s*(?:de\s+)?(?:factura|fra|ticket|tique|documento|doc)\.?|factura\s*(?:n[º°o.]|num(?:ero)?\.?)?|fra\.?\s*(?:n[º°o.])?|invoice\s*(?:no\.?|number|#)?|(?:ticket|tique)\s*(?:n[º°o.]|num(?:ero)?\.?)?|n[º°]\s*doc\.?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9/\-.]{2,24})/gi;
  for (const l of lineas) {
    for (const m of l.matchAll(re)) {
      const tok = m[1]!.replace(/[.\-/]+$/, "");
      if (tok.length < 3 || !/\d/.test(tok)) continue;
      if (fechasEnTexto(norm(tok)).length) continue;
      if (nifs.has(normalizarNif(tok))) continue;
      if (/^\d{1,2}[:.]\d{2}$/.test(tok)) continue; // hora
      return tok.toUpperCase();
    }
  }
  return null;
}

/* ============================ Proveedor ============================ */

const RE_SUFIJO_SOCIEDAD = /\b(s\.?\s?l\.?\s?u?\.?|s\.?\s?a\.?\s?u?\.?|s\.?\s?l\.?\s?l\.?|s\.?\s?coop\.?|c\.?\s?b\.?|s\.?\s?c\.?|slp|s\.?\s?l\.?\s?p\.?|sociedad|cooperativa)\s*$/i;
const RE_LINEA_NO_NOMBRE =
  /^(factura|ticket|tique|simplificada|original|duplicado|copia|fecha|hora|n[º°o.]|www\.|http|tel|telf|fax|c\/|calle|avda|avenida|plaza|paseo|cp\b|c\.p|nif|cif|n\.i\.f|\d|gracias|bienvenid|le atendio|atendido)/;

function extraerProveedor(lineas: string[], nl: string[]): string | null {
  const limite = Math.min(lineas.length, 12);
  const aceptable = (i: number): string | null => {
    let l = lineas[i]!.replace(/^(raz[oó]n social|empresa|proveedor|emisor|vendedor|comercio|nombre)\s*[:\-]\s*/i, "");
    l = l.replace(/[^\p{L}\p{N}\s.,&'\-/()]/gu, " ").replace(/\s+/g, " ").trim();
    const letras = (l.match(/\p{L}/gu) ?? []).length;
    if (letras < 3) return null;
    if (RE_LINEA_NO_NOMBRE.test(nl[i]!) && !/^(raz[oó]n|empresa|proveedor|emisor|vendedor|comercio)/i.test(lineas[i]!)) return null;
    const tieneNif = new RegExp(RE_NIF_TEXTO.source).test(l.toUpperCase());
    if (tieneNif && letras < 8) return null;
    return l.slice(0, 80);
  };
  let primero: string | null = null;
  for (let i = 0; i < limite; i++) {
    const l = aceptable(i);
    if (!l) continue;
    if (RE_SUFIJO_SOCIEDAD.test(l)) return l;
    if (primero === null) primero = l;
  }
  return primero;
}

/* ============================ Método de pago ============================ */

function detectarMetodoPago(n: string): MetodoPago | null {
  if (/\bbizum\b/.test(n)) return "bizum";
  if (/domicili|adeudo|recibo sepa|cargo en cuenta/.test(n)) return "domiciliacion";
  if (/transferencia|transf\.|ingreso en cuenta/.test(n)) return "transferencia";
  if (/tarjeta|\bvisa\b|mastercard|maestro|contactless|\btpv\b|datafono|\bdebito\b|\bcredito\b|american express|\bamex\b|apple pay|google pay|autorizacion\s*:?\s*\d|aprobad[oa]/.test(n)) return "tarjeta";
  if (/efectivo|\bcash\b|contado|metalico|\bcambio\b|entregado/.test(n)) return "efectivo";
  return null;
}

/* ============================ Categoría ============================ */

const PALABRAS_CATEGORIA: [CategoriaGasto, RegExp][] = [
  ["combustible", /\b(repsol|cepsa|moeve|galp|shell|ballenoil|plenergy|gasolina|gasoleo|diesel|carburante|estacion de servicio|surtidor)\b/],
  ["kilometraje", /\b(kilometraje|desplazamiento en vehiculo propio|km recorridos)\b/],
  ["dietas", /\b(dietas?|manutencion)\b/],
  ["transporte", /\b(taxi|uber|cabify|bolt|renfe|alsa|autobus|metro|parking|aparcamiento|peaje|autopista|vueling|iberia|ryanair|easyjet|avion|billete|blablacar|emt|tranvia|ave)\b/],
  ["comidas", /\b(restaurante|cafeteria|cafe|bar|cerveceria|taberna|pizzeria|hamburgueseria|mcdonald|burger king|telepizza|menu del dia|menu|comida|cena|desayuno|bocadillo|tapas|kebab|panaderia|bodega)\b/],
  ["suministros", /\b(iberdrola|endesa|naturgy|electricidad|energia|agua|canal de isabel|aqualia|aigues|movistar|vodafone|orange|digi|yoigo|masmovil|telefonia|fibra|internet|suministro|gas natural|luz)\b/],
  ["alquiler", /\b(alquiler|arrendamiento|renta mensual|arrendador|inquilino)\b/],
  ["servicios_profesionales", /\b(honorarios|asesoria|gestoria|abogad[oa]|notari[oa]|consultoria|servicios profesionales|procurador|arquitect[oa]|ingenier[oa]|traduccion)\b/],
  ["material_oficina", /\b(papeleria|material de oficina|toner|cartucho|folios|boligrafo|office depot|staples|rotulador|carpeta|archivador)\b/],
  ["software", /\b(software|licencia|suscripcion|saas|hosting|dominio|microsoft|adobe|google workspace|openai|anthropic|github|vercel|netlify|aws|digitalocean|dropbox|notion|slack|zoom|cloud)\b/],
  ["publicidad", /\b(publicidad|google ads|meta ads|facebook ads|marketing|imprenta|rotulacion|tarjetas de visita|cartel)\b/],
  ["seguros", /\b(seguros?|mapfre|axa|allianz|poliza|sanitas|adeslas|linea directa|mutua|aseguradora?)\b/],
  ["formacion", /\b(curso|formacion|matricula|master|udemy|academia|seminario|congreso|taller)\b/],
  ["impuestos_tasas", /\b(tasa|tasas|impuesto|ibi|ayuntamiento|agencia tributaria|dgt|itv|tributo|registro mercantil|sello)\b/],
  ["cuota_autonomo", /\b(tgss|seguridad social|cuota de autonomos|cuota autonomo|reta)\b/],
  ["equipos", /\b(ordenador|portatil|monitor|impresora|smartphone|movil|tablet|pccomponentes|pc componentes|mediamarkt|media markt|apple store|fnac|worten|maquinaria|herramienta|mobiliario|servidor|teclado|raton)\b/],
];

/** Sugiere la categoría contando coincidencias de palabras clave (el proveedor pesa más). */
export function sugerirCategoria(texto: string, proveedor?: string | null): CategoriaGasto {
  const n = norm(texto);
  const p = norm(proveedor ?? "");
  let mejor: CategoriaGasto = "otros";
  let mejorPuntos = 0;
  for (const [cat, re] of PALABRAS_CATEGORIA) {
    const global = new RegExp(re.source, "g");
    let puntos = (n.match(global) ?? []).length;
    if (p && re.test(p)) puntos += 3;
    if (puntos > mejorPuntos) {
      mejorPuntos = puntos;
      mejor = cat;
    }
  }
  return mejor;
}

/* ============================ IVA ============================ */

const TIPOS_VALIDOS: readonly number[] = [21, 10, 4, 0];

function pctsEnLinea(n: string): number[] {
  const res: number[] = [];
  for (const m of n.matchAll(/(\d{1,2})(?:[.,]0+)?\s*%/g)) {
    const v = Number(m[1]);
    if (TIPOS_VALIDOS.includes(v)) res.push(v);
  }
  if (!res.length) {
    const m = /\b(?:iva|i\.v\.a\.?)\s*(?:al\s*)?(21|10|4)(?:[.,]0+)?(?![\d.,])/.exec(n);
    if (m) res.push(Number(m[1]));
  }
  return res;
}

function inferirTipo(base: number, cuota: number): TipoIva | null {
  if (base <= 0) return null;
  if (cuota === 0) return 0;
  const ratio = (cuota / base) * 100;
  for (const t of [21, 10, 4] as const) if (Math.abs(ratio - t) <= 0.8) return t;
  return null;
}

interface ResultadoIva {
  filas: DesgloseIva[];
  calculado: boolean;
}

function extraerIva(lineas: string[], nl: string[], total: number | null, avisos: string[]): ResultadoIva {
  const filas: DesgloseIva[] = [];
  const vistas = new Set<string>();
  const cuotaPorPct = new Map<number, number>();
  const pctsMencionados = new Set<number>();
  let baseGlobal: number | null = null;
  let cuotaGlobal: number | null = null;

  lineas.forEach((linea, i) => {
    const n = nl[i]!;
    const pcts = pctsEnLinea(n);
    const imps = importesEnLinea(linea).filter((v) => v >= 0);
    const esBase = /\bbase\b|b\.\s?imp|importe neto|\bneto\b|\bsubtotal\b|sub-total/.test(n);
    const esIva = /\biva\b|i\.v\.a|\bcuota\b|impuesto/.test(n) && !/\bbase\b/.test(n);

    if (pcts.length === 1) {
      const pct = pcts[0]!;
      if (imps.length >= 2) {
        const cand = imps.slice(0, 3);
        let par: [number, number] | null = null;
        outer: for (let a = 0; a < cand.length; a++) {
          for (let b = 0; b < cand.length; b++) {
            if (a === b) continue;
            const encaja = pct === 0 ? cand[b] === 0 : cerca(r2((cand[a]! * pct) / 100), cand[b]!, 0.021);
            if (encaja && (pct === 0 || cand[a]! > cand[b]!)) {
              par = [cand[a]!, cand[b]!];
              break outer;
            }
          }
        }
        if (par) {
          const clave = `${pct}|${par[0]}|${par[1]}`;
          if (!vistas.has(clave)) {
            vistas.add(clave);
            filas.push({ iva_pct: pct as TipoIva, base: par[0], cuota: par[1] });
          }
          return;
        }
      }
      if (imps.length === 1 && !(total !== null && cerca(imps[0]!, total))) {
        if (esBase) {
          if (pct === 0) {
            const clave = `0|${imps[0]}|0`;
            if (!vistas.has(clave)) {
              vistas.add(clave);
              filas.push({ iva_pct: 0, base: imps[0]!, cuota: 0 });
            }
          } else baseGlobal ??= imps[0]!;
          return;
        }
        if (esIva) {
          cuotaPorPct.set(pct, imps[0]!);
          return;
        }
      }
      if (imps.length === 0 && /\biva\b|i\.v\.a/.test(n)) pctsMencionados.add(pct);
      return;
    }

    if (pcts.length === 0 && imps.length >= 1) {
      const v = imps[imps.length - 1]!;
      if (total !== null && cerca(v, total) && !esBase) return;
      if (esBase && baseGlobal === null) baseGlobal = imps[0]!;
      else if (esIva && cuotaGlobal === null && /\biva\b|i\.v\.a|\bcuota\b/.test(n)) cuotaGlobal = v;
    }
  });

  if (filas.length) return { filas, calculado: false };

  // Sin tabla de desglose: reconstruir con lo disponible.
  if (cuotaPorPct.size) {
    for (const [pct, cuota] of cuotaPorPct) {
      let base: number;
      if (cuotaPorPct.size === 1 && baseGlobal !== null && pct > 0 && cerca(r2((baseGlobal * pct) / 100), cuota, 0.05)) base = baseGlobal;
      else if (pct > 0) base = r2((cuota * 100) / pct);
      else base = baseGlobal ?? 0;
      filas.push({ iva_pct: pct as TipoIva, base, cuota });
    }
    return { filas, calculado: !(cuotaPorPct.size === 1 && baseGlobal !== null) };
  }
  if (baseGlobal !== null && cuotaGlobal !== null) {
    const t = inferirTipo(baseGlobal, cuotaGlobal);
    if (t !== null) return { filas: [{ iva_pct: t, base: baseGlobal, cuota: cuotaGlobal }], calculado: false };
    avisos.push("No se pudo deducir el tipo de IVA a partir de base y cuota");
  }
  if (pctsMencionados.size === 1) {
    const pct = [...pctsMencionados][0]! as TipoIva;
    if (baseGlobal !== null) return { filas: [{ iva_pct: pct, base: baseGlobal, cuota: r2((baseGlobal * pct) / 100) }], calculado: true };
    if (total !== null) {
      const base = r2(total / (1 + pct / 100));
      return { filas: [{ iva_pct: pct, base, cuota: r2(total - base) }], calculado: true };
    }
  }
  if (baseGlobal !== null && total !== null && total > baseGlobal) {
    const t = inferirTipo(baseGlobal, r2(total - baseGlobal));
    if (t !== null) return { filas: [{ iva_pct: t, base: baseGlobal, cuota: r2(total - baseGlobal) }], calculado: true };
  }
  const textoPlano = nl.join(" ");
  if (total !== null && /\b(exent[oa]|no sujet[oa]|sin iva|iva 0)\b/.test(textoPlano)) {
    return { filas: [{ iva_pct: 0, base: total, cuota: 0 }], calculado: true };
  }
  return { filas: [], calculado: false };
}

/* ============================ Retención IRPF ============================ */

function extraerRetencion(lineas: string[], nl: string[], base: number | null): { importe: number | null; pct: number | null } {
  let importe: number | null = null;
  let pct: number | null = null;
  lineas.forEach((l, i) => {
    if (importe !== null) return;
    if (!/retencion|\birpf\b|i\.r\.p\.f/.test(nl[i]!)) return;
    const p = /(\d{1,2})(?:[.,]\d+)?\s*%/.exec(l);
    const imps = importesEnLinea(l).map(Math.abs).filter((v) => v > 0);
    if (p) pct = Number(p[1]);
    if (imps.length) importe = imps[imps.length - 1]!;
  });
  if (importe !== null && base !== null && importe >= base) importe = null; // incoherente
  if (importe === null && pct !== null && base !== null) importe = r2((base * pct) / 100);
  if (importe !== null && pct === null && base !== null && base > 0) {
    const bruto = (importe / base) * 100;
    const mas = [1, 2, 7, 15, 19, 21, 24].find((x) => Math.abs(bruto - x) <= 0.3);
    if (mas !== undefined) pct = mas;
  }
  return { importe, pct };
}

/* ============================ Total ============================ */

function extraerTotales(lineas: string[], nl: string[]): { candidatos: { v: number; prio: number }[]; maxGlobal: number | null } {
  const candidatos: { v: number; prio: number }[] = [];
  let maxGlobal: number | null = null;
  lineas.forEach((l, i) => {
    const imps = importesEnLinea(l);
    for (const v of imps) if (v > 0 && (maxGlobal === null || v > maxGlobal)) maxGlobal = v;
    const n = nl[i]!;
    if (!/\btotal\b|\ba pagar\b|importe a pagar/.test(n)) return;
    if (/sub\s*-?\s*total|total\s+(base|cuota|impuestos?|descuentos?|dto\b|ahorro|art|unid|lineas|entregado|recibido|cambio|puntos|bruto|neto|retencion|irpf)|total\s+iva(?!\s*inc)/.test(n)) return;
    let vs = imps.filter((v) => v > 0);
    if (!vs.length && i + 1 < lineas.length && !/[a-z]{3,}/.test(nl[i + 1]!)) vs = importesEnLinea(lineas[i + 1]!).filter((v) => v > 0);
    if (!vs.length) return;
    const prio = /total factura|importe total|total a pagar|a pagar|total \(?(?:eur|€)/.test(n) ? 2 : 1;
    candidatos.push({ v: vs[vs.length - 1]!, prio });
  });
  return { candidatos, maxGlobal };
}

/* ============================ Clasificación del documento ============================ */

function clasificarDocumento(
  nl: string[], nifs: CandidatoNif[], nifEmpresa: string, nifProveedor: string | null, textoCompacto: string,
): { tipo: TipoDocumento; receptorPresente: boolean } {
  const empresaEnTexto =
    nifEmpresa.length >= 8 && (nifs.some((c) => c.nif === nifEmpresa) || textoCompacto.includes(nifEmpresa));
  const hayFactura = nl.some((l) => /\bfactura\b/.test(l.replace(/factura\s+simplificada/g, "")));
  const reCliente =
    /(?<!(?:n[º°o.]?|num\w*|codigo|cod\.?|tarjeta|socio|id|atencion al|servicio de|servicio al)\s*)\b(cliente|destinatario|receptor|facturar a)\s*:\s*\S{3,}/;
  const bloqueCliente = nl.some((l) => reCliente.test(l) || /^datos del cliente\b/.test(l));
  const otroNifReceptor = nifs.some((c) => c.nif !== nifProveedor && c.nif !== nifEmpresa && c.valido);
  if (empresaEnTexto) return { tipo: "factura_completa", receptorPresente: true };
  if (hayFactura && (bloqueCliente || otroNifReceptor)) return { tipo: "factura_completa", receptorPresente: false };
  return { tipo: "ticket_simplificado", receptorPresente: false };
}

/* ============================ Función principal ============================ */

export interface OpcionesParseo {
  /** NIF del autónomo/empresa receptor (empresa.nif) para decidir factura completa vs ticket. */
  nifEmpresa?: string | null;
  hoy?: Date;
}

export function parseTicket(texto: string, opts: OpcionesParseo = {}): TicketParseado {
  const avisos: string[] = [];
  const hoy = opts.hoy ?? new Date();
  const nifEmpresa = normalizarNif(opts.nifEmpresa);
  const lineas = aLineas(texto);
  const nl = lineas.map(norm);
  const compacto = texto.toUpperCase().replace(/[\s.\-_]/g, "");

  /* NIF del proveedor: el primero que no sea el del autónomo ni esté en bloque de cliente. */
  const nifs = buscarNifs(lineas);
  const reReceptor = /\b(cliente|destinatario|receptor|facturar a|comprador)\b/;
  const reEmisor = /\b(proveedor|emisor|vendedor|empresa)\b/;
  const esReceptor = (c: CandidatoNif) =>
    (nifEmpresa !== "" && c.nif === nifEmpresa) ||
    ((reReceptor.test(nl[c.linea]!) || (c.linea > 0 && reReceptor.test(nl[c.linea - 1]!))) && !reEmisor.test(nl[c.linea]!));
  const posibles = nifs.filter((c) => !esReceptor(c));
  const elegido =
    posibles.find((c) => c.valido) ??
    posibles.find((c) => /\b(nif|cif|n\.i\.f|c\.i\.f)\b/.test(nl[c.linea]!)) ??
    null;
  const nifProveedor = elegido?.nif ?? null;
  if (elegido && !elegido.valido) avisos.push("El NIF del proveedor no supera la validación del dígito de control: revísalo");
  if (!elegido) avisos.push("No se detectó el NIF del proveedor");

  const cls = clasificarDocumento(nl, nifs, nifEmpresa, nifProveedor, compacto);

  const fecha = extraerFecha(nl, hoy);
  if (!fecha) avisos.push("No se detectó la fecha");
  const proveedor = extraerProveedor(lineas, nl);
  const numero = extraerNumeroFactura(lineas, new Set(nifs.map((c) => c.nif)));

  /* Importes */
  const { candidatos, maxGlobal } = extraerTotales(lineas, nl);
  const totalEtiquetado =
    candidatos.length === 0 ? null : [...candidatos].sort((a, b) => b.prio - a.prio || b.v - a.v)[0]!.v;
  const iva = extraerIva(lineas, nl, totalEtiquetado, avisos);
  let base: number | null = iva.filas.length ? r2(iva.filas.reduce((s, f) => s + f.base, 0)) : null;
  const cuota: number | null = iva.filas.length ? r2(iva.filas.reduce((s, f) => s + f.cuota, 0)) : null;
  const ret = extraerRetencion(lineas, nl, base);
  const retencion = ret.importe;

  // Total: preferir el candidato que cuadra con base + IVA; si cuadra neto de retención, volver al bruto.
  let total: number | null = totalEtiquetado;
  if (base !== null && cuota !== null) {
    const bruto = r2(base + cuota);
    const neto = retencion !== null ? r2(bruto - retencion) : null;
    if (candidatos.some((c) => cerca(c.v, bruto, 0.05))) total = bruto;
    else if (neto !== null && candidatos.some((c) => cerca(c.v, neto, 0.05))) total = bruto;
    else if (total === null) total = bruto;
    else if (!cerca(total, bruto, 0.05)) avisos.push("Base + IVA no cuadra con el total: revisa los importes");
  }
  if (total === null && maxGlobal !== null) {
    total = maxGlobal;
    avisos.push("Total deducido del mayor importe del documento: revísalo");
  }
  if (total === null) avisos.push("No se detectó el total");
  if (iva.filas.length === 0 && total !== null) avisos.push("No se detectó el desglose de IVA");
  if (iva.calculado) avisos.push("IVA calculado a partir del total: revisa base y cuota");
  if (base === null && total !== null && cuota !== null) base = r2(total - cuota);

  const principal = iva.filas.length ? [...iva.filas].sort((a, b) => b.base - a.base)[0]!.iva_pct : null;

  /* Resto de campos */
  const categoria = sugerirCategoria(texto, proveedor);
  const alquiler = /alquiler|arrendamiento|inmueble|arrendador/.test(norm(texto)) || categoria === "alquiler";
  const tipoRet: TipoRetencion = retencion !== null && retencion > 0 ? (alquiler ? "alquiler" : "profesional") : "ninguna";
  const metodo = detectarMetodoPago(norm(texto));

  /* Confianza del análisis */
  let conf = 0;
  if (total !== null) conf += 0.25;
  if (fecha) conf += 0.15;
  if (nifProveedor) conf += elegido?.valido ? 0.15 : 0.05;
  if (proveedor) conf += 0.1;
  if (iva.filas.length) conf += iva.calculado ? 0.1 : 0.2;
  if (numero) conf += 0.05;
  if (metodo) conf += 0.05;
  if (!avisos.some((a) => a.includes("no cuadra"))) conf += 0.05;

  return {
    proveedor,
    nif_proveedor: nifProveedor,
    nif_proveedor_valido: !!elegido?.valido,
    fecha,
    numero_factura: numero,
    base_imponible: base,
    tipo_iva: principal,
    cuota_iva: cuota,
    desglose_iva: iva.filas,
    retencion_irpf: retencion,
    retencion_pct: ret.pct,
    tipo_retencion: tipoRet,
    total,
    categoria,
    metodo_pago: metodo,
    tipo_documento: cls.tipo,
    nif_receptor_presente: cls.receptorPresente,
    confianza: Math.min(1, r2(conf)),
    avisos,
  };
}
