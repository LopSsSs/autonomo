/** Parsers de extractos bancarios: CSV (formato español) y Norma 43 (AEB cuaderno 43). Funciones puras. */
export type MovimientoBanco = { cuenta: string | null; fecha: string; importe: number; concepto: string; referencia: string };

/** "1.234,56" · "-1234.56" · "1 234,56 €" → número */
export function parseNumeroES(s: string): number {
  const bruto = s.trim();
  // negativos: «-5», «−5» (menos tipográfico), «(5)» y el signo detrás típico de algunos bancos «5-»
  const negativo = /^[-−–(]/.test(bruto) || /[-−–)]$/.test(bruto);
  let t = bruto.replace(/[^\d,.]/g, "");
  if (!/\d/.test(t)) return NaN;
  const coma = t.lastIndexOf(","), punto = t.lastIndexOf(".");
  if (coma > punto) t = t.replace(/\./g, "").replace(",", ".");
  else if (punto > coma && coma !== -1) t = t.replace(/,/g, "");
  else if (coma !== -1) t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); // «1.234» y «1.234.567» son miles en español
  const n = Number(t);
  return Number.isFinite(n) ? (negativo ? -n : n) : NaN;
}
function fechaIso(y: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1) return null;
  const maxDia = new Date(Date.UTC(y, mes, 0)).getUTCDate();
  if (dia > maxDia) return null;
  return `${String(y).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
/** dd/mm/aaaa · dd-mm-aa · aaaa-mm-dd → ISO (null si no existe en el calendario) */
export function parseFechaES(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(t);
  if (m) return fechaIso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d)/.exec(t);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return fechaIso(y, Number(m[2]), Number(m[1]));
}
function dividir(linea: string, sep: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (const ch of linea) {
    if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}
export function parseCSV(texto: string): MovimientoBanco[] {
  const lineas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lineas.length === 0) return [];
  const cabecera = lineas[0];
  const sep = [";", "\t", ","].map((s) => [s, cabecera.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const celdas = dividir(cabecera, sep).map((c) => c.toLowerCase());
  const tieneCab = celdas.some((c) => /fecha|date|concepto|importe|amount/.test(c));
  const idx = (re: RegExp, def: number) => { const i = celdas.findIndex((c) => re.test(c)); return tieneCab && i >= 0 ? i : def; };
  const iF = idx(/fecha|date/, 0), iC = idx(/concepto|descrip|detalle|movimiento/, 1), iI = idx(/importe|amount|cantidad/, 2), iR = idx(/ref/, -1);
  const res: MovimientoBanco[] = [];
  for (const l of lineas.slice(tieneCab ? 1 : 0)) {
    const c = dividir(l, sep);
    const fecha = parseFechaES(c[iF] ?? ""); const importe = parseNumeroES(c[iI] ?? "");
    if (!fecha || !Number.isFinite(importe)) continue;
    res.push({ cuenta: null, fecha, importe, concepto: c[iC] ?? "", referencia: iR >= 0 ? c[iR] ?? "" : "" });
  }
  return res;
}
/** Norma 43: registro 11 cabecera de cuenta, 22 movimiento, 23 concepto complementario. */
export function parseNorma43(texto: string): MovimientoBanco[] {
  const res: MovimientoBanco[] = []; let cuenta: string | null = null;
  for (const l of texto.split(/\r?\n/)) {
    const t = l.slice(0, 2);
    if (t === "11") cuenta = `${l.slice(2, 6)}${l.slice(6, 10)}${l.slice(10, 20)}`;
    else if (t === "22") {
      const f = l.slice(10, 16);
      if (!/^\d{6}$/.test(f) || !/^\d{14}$/.test(l.slice(28, 42))) continue; // registro malformado o importe en blanco
      const fecha = fechaIso(Number(f.slice(0, 2)) < 70 ? 2000 + Number(f.slice(0, 2)) : 1900 + Number(f.slice(0, 2)), Number(f.slice(2, 4)), Number(f.slice(4, 6)));
      if (!fecha) continue;
      const cent = Number(l.slice(28, 42));
      res.push({ cuenta, fecha, importe: (l.slice(27, 28) === "1" ? -1 : 1) * cent / 100, concepto: "", referencia: `${l.slice(42, 52).trim()} ${l.slice(52, 64).trim()}`.trim() });
    } else if (t === "23" && res.length) {
      res[res.length - 1].concepto = `${res[res.length - 1].concepto} ${l.slice(4, 80).trim()}`.trim();
    }
  }
  return res;
}
export async function huellaMovimiento(m: MovimientoBanco): Promise<string> {
  const data = new TextEncoder().encode([m.cuenta ?? "", m.fecha, m.importe.toFixed(2), m.concepto, m.referencia].join("|"));
  const h = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
/* ---- API de alto nivel usada por los componentes de importación ---- */
export type MovimientoImportado = { cuenta_iban: string | null; fecha: string; importe: number; concepto: string; referencia: string; origen: "csv" | "norma43" };
export type ExtractoParseado = { formato: "csv" | "norma43"; movimientos: MovimientoImportado[]; avisos: string[]; omitidas: number };

/** UTF-8 si es válido; si no, Windows-1252 (habitual en extractos de bancos españoles). */
export function decodificarTexto(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}
export function esNorma43(texto: string): boolean {
  return /^11\d{18}/m.test(texto.replace(/^\uFEFF/, ""));
}
export function parseExtracto(texto: string, cuentaPorDefecto = ""): ExtractoParseado {
  const n43 = esNorma43(texto);
  const base = n43 ? parseNorma43(texto) : parseCSV(texto);
  const total = texto.split(/\r?\n/).filter((l) => l.trim()).length - (n43 ? 0 : 1);
  const movimientos = base.map((m) => ({
    cuenta_iban: m.cuenta ?? (cuentaPorDefecto.trim() || null), fecha: m.fecha, importe: m.importe,
    concepto: m.concepto, referencia: m.referencia, origen: (n43 ? "norma43" : "csv") as "csv" | "norma43",
  }));
  const avisos: string[] = [];
  if (movimientos.length === 0) avisos.push("No se reconoció ningún movimiento: revisa el formato (CSV con fecha, concepto e importe, o Norma 43).");
  return { formato: n43 ? "norma43" : "csv", movimientos, avisos, omitidas: n43 ? 0 : Math.max(total - movimientos.length, 0) };
}
export async function sha256Hex(texto: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** Huella por movimiento; los idénticos del mismo extracto se distinguen con un contador para no perder ninguno. */
export async function huellasUnicas(movs: MovimientoImportado[]): Promise<string[]> {
  const visto = new Map<string, number>();
  const out: string[] = [];
  for (const m of movs) {
    const clave = [m.cuenta_iban ?? "", m.fecha, m.importe.toFixed(2), m.concepto, m.referencia].join("|");
    const n = (visto.get(clave) ?? 0) + 1; visto.set(clave, n);
    out.push(await sha256Hex(n === 1 ? clave : `${clave}|#${n}`));
  }
  return out;
}