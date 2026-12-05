/**
 * Importación de contactos desde Excel/CSV: detecta las columnas por la cabecera y, sobre todo, por el contenido
 * (portado de «Decenal Envíos», probado con los Excel reales: un teléfono nunca acaba en Nombre ni en Empresa).
 * Trabaja sobre filas ya leídas (matriz de celdas de texto): la lectura del archivo va aparte.
 */
import { emailValido, normalizarEmail } from "./plantilla";

export type Rol = "email" | "nombre" | "empresa" | "telefono";
export type Mapa = { email: number; nombre: number; empresa: number; telefono: number; telefono2: number };
export type ContactoImportado = { email: string; nombre: string; empresa: string; telefono: string; telefono2: string };
export type Deteccion = { cabecera: boolean; mapa: Mapa; ancho: number };
export type ResultadoImportacion = {
  validos: ContactoImportado[];
  invalidos: { fila: number; email: string }[];
  duplicados: number;
  yaEnviados: number;
  bajas: number;
};

const SINONIMOS: Record<Rol, string[]> = {
  email: ["email", "e-mail", "e mail", "correo", "correo electronico", "mail"],
  nombre: ["nombre", "contacto", "persona", "name", "responsable", "nombre y apellidos", "nombre completo"],
  empresa: ["empresa", "razon social", "compania", "sociedad", "company", "denominacion", "cliente"],
  telefono: ["telefono", "tel", "telf", "tlf", "movil", "phone", "celular"],
};
const RE_EMAIL_CELDA = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const RE_TELEFONO_CELDA = /^[\d\s+().-]{6,20}$/;
const RE_EMPRESA = /\b(s\.?\s?l\.?\s?u?\.?|s\.?\s?l\.?\s?p\.?|s\.?\s?a\.?|s\.?\s?coop|c\.?\s?b\.?|construcci\w+|promoci\w+|promotora|inmobiliari\w+|arquitectur\w+|arquitectos|ingenier[ií]a|edificaci\w+|reformas|obras|gesti[oó]n|servicios|grupo|estudio|proyectos|hermanos)\b/i;

export function normalizarTexto(texto: unknown): string {
  return String(texto ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Un teléfono: solo dígitos y símbolos habituales, con al menos 7 cifras. */
export function esTelefono(valor: unknown): boolean {
  const t = String(valor ?? "").trim();
  return RE_TELEFONO_CELDA.test(t) && t.replace(/\D/g, "").length >= 7;
}

export function esEmpresa(valor: unknown): boolean {
  return RE_EMPRESA.test(String(valor ?? ""));
}

/** Qué columna es según el título de la cabecera (comparación exacta, no por trozos de palabra). */
export function rolDeCabecera(texto: unknown): Rol | null {
  const t = normalizarTexto(texto);
  if (!t) return null;
  if (SINONIMOS.email.includes(t)) return "email";
  if (/^(telefono|tel|telf|tlf|movil|phone|celular)\b/.test(t)) return "telefono";
  if (SINONIMOS.nombre.includes(t) || /^nombre\b/.test(t)) return "nombre";
  if (SINONIMOS.empresa.includes(t) || /^(empresa|razon social|compania|sociedad|company|denominacion)\b/.test(t)) return "empresa";
  return null;
}

export function letraColumna(indice: number): string {
  let s = "";
  for (let i = indice + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

type Stat = { i: number; relleno: number; email: number; telefono: number; empresa: number };

export function detectarColumnas(filas: string[][]): Deteccion {
  const ancho = Math.max(0, ...filas.slice(0, 200).map((f) => f.length));
  const primera = (filas[0] ?? []).map(normalizarTexto);
  const cabecera = !primera.some((c) => c.includes("@")) && primera.some((c) => rolDeCabecera(c) !== null);
  const mapa: Mapa = { email: -1, nombre: -1, empresa: -1, telefono: -1, telefono2: -1 };
  if (cabecera) {
    primera.forEach((c, i) => {
      const rol = rolDeCabecera(c);
      if (rol === "telefono") {
        if (mapa.telefono < 0) mapa.telefono = i;
        else if (mapa.telefono2 < 0) mapa.telefono2 = i;
      } else if (rol && mapa[rol] < 0) {
        mapa[rol] = i;
      }
    });
  }

  // Características de cada columna según su contenido (primeras 200 filas de datos).
  const inicio = cabecera ? 1 : 0;
  const datos = filas.slice(inicio, inicio + 200);
  const stats: Stat[] = Array.from({ length: ancho }, (_, i) => {
    const v = datos.map((f) => String(f[i] ?? "").trim()).filter(Boolean);
    const n = v.length || 1;
    return {
      i,
      relleno: v.length / (datos.length || 1),
      email: v.filter((x) => RE_EMAIL_CELDA.test(x)).length / n,
      telefono: v.filter(esTelefono).length / n,
      empresa: v.filter(esEmpresa).length / n,
    };
  });
  const stat = (i: number): Stat => stats[i] ?? { i, relleno: 0, email: 0, telefono: 0, empresa: 0 };

  // El contenido manda sobre la cabecera: una columna de teléfonos nunca es nombre ni empresa.
  for (const rol of ["nombre", "empresa"] as const) {
    if (mapa[rol] >= 0 && stat(mapa[rol]).telefono >= 0.4) mapa[rol] = -1;
  }
  if (mapa.email >= 0 && stat(mapa.email).email < 0.3) mapa.email = -1;

  const usadas = () => new Set(Object.values(mapa).filter((i) => i >= 0));

  if (mapa.email < 0) {
    const mejor = stats.filter((s) => !usadas().has(s.i)).sort((a, b) => b.email - a.email)[0];
    if (mejor && mejor.email > 0.5) mapa.email = mejor.i;
  }

  // Teléfonos: cualquier columna donde la mayoría de valores parecen teléfonos (aunque esté casi vacía).
  for (const s of stats.filter((x) => !usadas().has(x.i) && x.telefono >= 0.25 && x.relleno > 0)) {
    if (mapa.telefono < 0) mapa.telefono = s.i;
    else if (mapa.telefono2 < 0) mapa.telefono2 = s.i;
  }

  // Textos que quedan: se reparten entre nombre y empresa según parezcan o no una empresa.
  const textos = stats.filter((s) => !usadas().has(s.i) && s.email < 0.3 && s.telefono < 0.25 && s.relleno > 0.15);
  const [t0, t1] = textos;
  if (mapa.nombre < 0 && mapa.empresa < 0) {
    if (textos.length === 1 && t0) {
      if (t0.empresa > 0.5) mapa.empresa = t0.i;
      else mapa.nombre = t0.i;
    } else if (textos.length >= 2 && t0 && t1) {
      const porEmpresa = [...textos].sort((a, b) => b.empresa - a.empresa)[0] ?? t0;
      if (porEmpresa.empresa > 0.3) {
        mapa.empresa = porEmpresa.i;
        mapa.nombre = (textos.find((s) => s.i !== porEmpresa.i) ?? t1).i;
      } else {
        mapa.nombre = t0.i;
        mapa.empresa = t1.i;
      }
    }
  } else if (mapa.nombre < 0 && t0) {
    mapa.nombre = t0.i;
  } else if (mapa.empresa < 0 && t0 && t0.empresa > 0.3) {
    mapa.empresa = t0.i;
  }
  return { cabecera, mapa, ancho };
}

/** Un teléfono nunca se queda en Nombre ni en Empresa: pasa a Teléfono. */
function ordenarContacto(c: ContactoImportado): ContactoImportado {
  for (const campo of ["nombre", "empresa"] as const) {
    if (esTelefono(c[campo])) {
      const t = c[campo];
      c[campo] = "";
      if (!c.telefono) c.telefono = t;
      else if (!c.telefono2 && c.telefono !== t) c.telefono2 = t;
    }
  }
  return c;
}

/**
 * Convierte las filas en contactos con el mapa elegido: descarta correos no válidos, duplicados dentro del archivo,
 * bajas y (si se pasan) los que ya recibieron un envío real.
 */
export function construirContactos(
  filas: string[][],
  det: Pick<Deteccion, "cabecera" | "mapa">,
  { yaEnviados = new Set<string>(), bajas = new Set<string>() }: { yaEnviados?: Set<string>; bajas?: Set<string> } = {},
): ResultadoImportacion {
  const celda = (fila: string[], i: number) => (i >= 0 ? String(fila[i] ?? "").trim() : "");
  const vistos = new Set<string>();
  const res: ResultadoImportacion = { validos: [], invalidos: [], duplicados: 0, yaEnviados: 0, bajas: 0 };
  const inicio = det.cabecera ? 1 : 0;
  filas.slice(inicio).forEach((f, k) => {
    const c = ordenarContacto({
      email: normalizarEmail(celda(f, det.mapa.email)),
      nombre: celda(f, det.mapa.nombre).slice(0, 120),
      empresa: celda(f, det.mapa.empresa).slice(0, 160),
      telefono: celda(f, det.mapa.telefono).slice(0, 40),
      telefono2: celda(f, det.mapa.telefono2).slice(0, 40),
    });
    if (!emailValido(c.email)) {
      if (f.some((x) => String(x ?? "").trim())) res.invalidos.push({ fila: inicio + k + 1, email: c.email });
      return;
    }
    if (vistos.has(c.email)) { res.duplicados++; return; }
    vistos.add(c.email);
    if (bajas.has(c.email)) { res.bajas++; return; }
    if (yaEnviados.has(c.email)) { res.yaEnviados++; return; }
    res.validos.push(c);
  });
  return res;
}

/** CSV con «;» o «,» (lo detecta por la primera línea), comillas dobles y saltos de línea dentro de comillas. */
export function leerCsv(texto: string): string[][] {
  const limpio = texto.replace(/^﻿/, "");
  const primera = limpio.split(/\r?\n/, 1)[0] ?? "";
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ";" : ",";
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const ch = limpio[i];
    if (comillas) {
      if (ch === '"') {
        if (limpio[i + 1] === '"') { campo += '"'; i++; } else comillas = false;
      } else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && limpio[i + 1] === "\n") i++;
      fila.push(campo); filas.push(fila); fila = []; campo = "";
    } else campo += ch;
  }
  if (campo !== "" || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((c) => c.trim() !== ""));
}
