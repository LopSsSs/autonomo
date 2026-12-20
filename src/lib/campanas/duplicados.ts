import { normalizarEmail } from "./plantilla";
import type { ContactoCampana } from "./tipos";

export type MotivoDuplicado = "email" | "telefono" | "nombre_empresa" | "empresa";

export type GrupoDuplicados = {
  clave: string;
  motivo: MotivoDuplicado;
  etiqueta: string;
  conservar: ContactoCampana;
  eliminar: ContactoCampana[];
};

export type OpcionesDuplicados = {
  /** Si es true, también agrupa contactos que comparten el mismo nombre de empresa (aunque tengan distinto correo). */
  incluirMismaEmpresa?: boolean;
};

function normalizarTexto(valor: string | null | undefined): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Deja solo dígitos (quita +34 inicial si supera 9 dígitos) para comparar teléfonos españoles/internacionales. */
export function normalizarTelefono(valor: string | null | undefined): string {
  const digitos = String(valor ?? "").replace(/\D+/g, "");
  if (digitos.length < 9) return "";
  if (digitos.length === 11 && digitos.startsWith("34")) return digitos.slice(2);
  if (digitos.length === 13 && digitos.startsWith("0034")) return digitos.slice(4);
  return digitos;
}

/** Puntuación para decidir qué contacto conservar dentro de un grupo duplicado (mayor = mejor). */
function puntuarContacto(c: ContactoCampana): number {
  let pts = 0;
  if (c.limpieza === "hecha") pts += 4;
  else if (c.limpieza === "pendiente") pts += 1;
  if (c.nombre.trim()) pts += 3;
  if (c.empresa_nombre.trim()) pts += 2;
  if (c.telefono.trim()) pts += 2;
  if (c.telefono2.trim()) pts += 1;
  return pts;
}

function elegirMejor(lista: ContactoCampana[]): { conservar: ContactoCampana; eliminar: ContactoCampana[] } {
  const ordenados = [...lista].sort((a, b) => {
    const diff = puntuarContacto(b) - puntuarContacto(a);
    if (diff !== 0) return diff;
    const ta = Date.parse(a.created_at) || 0;
    const tb = Date.parse(b.created_at) || 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
  const [conservar, ...eliminar] = ordenados;
  return { conservar: conservar!, eliminar };
}

/**
 * Detecta contactos duplicados en `campana_contactos` por:
 * 1) mismo correo normalizado,
 * 2) mismo teléfono (≥ 9 dígitos),
 * 3) mismo nombre + empresa normalizados,
 * 4) opcionalmente, misma empresa (≥ 4 caracteres).
 *
 * Cada contacto duplicado aparece como máximo una vez en `idsEliminar`.
 */
export function detectarDuplicadosContactos(
  contactos: readonly ContactoCampana[],
  opciones: OpcionesDuplicados = {},
): { grupos: GrupoDuplicados[]; idsEliminar: string[] } {
  const marcadosEliminar = new Set<string>();
  const grupos: GrupoDuplicados[] = [];

  const procesarPorClave = (
    motivo: MotivoDuplicado,
    extractor: (c: ContactoCampana) => { clave: string; etiqueta: string } | null,
  ) => {
    const mapa = new Map<string, { etiqueta: string; items: ContactoCampana[] }>();
    for (const c of contactos) {
      if (marcadosEliminar.has(c.id)) continue;
      const res = extractor(c);
      if (!res) continue;
      const entrada = mapa.get(res.clave);
      if (entrada) entrada.items.push(c);
      else mapa.set(res.clave, { etiqueta: res.etiqueta, items: [c] });
    }
    for (const [clave, { etiqueta, items }] of mapa) {
      if (items.length < 2) continue;
      const { conservar, eliminar } = elegirMejor(items);
      for (const e of eliminar) marcadosEliminar.add(e.id);
      grupos.push({ clave: `${motivo}:${clave}`, motivo, etiqueta, conservar, eliminar });
    }
  };

  procesarPorClave("email", (c) => {
    const email = normalizarEmail(c.email);
    return email ? { clave: email, etiqueta: `Mismo correo (${email})` } : null;
  });

  procesarPorClave("telefono", (c) => {
    const tel = normalizarTelefono(c.telefono) || normalizarTelefono(c.telefono2);
    return tel ? { clave: tel, etiqueta: `Mismo teléfono (${c.telefono || c.telefono2})` } : null;
  });

  procesarPorClave("nombre_empresa", (c) => {
    const nom = normalizarTexto(c.nombre);
    const emp = normalizarTexto(c.empresa_nombre);
    if (nom.length < 3 || emp.length < 3) return null;
    return { clave: `${nom}|${emp}`, etiqueta: `Mismo contacto (${c.nombre} · ${c.empresa_nombre})` };
  });

  if (opciones.incluirMismaEmpresa) {
    procesarPorClave("empresa", (c) => {
      const emp = normalizarTexto(c.empresa_nombre);
      if (emp.length < 4) return null;
      return { clave: emp, etiqueta: `Misma empresa (${c.empresa_nombre})` };
    });
  }

  return { grupos, idsEliminar: [...marcadosEliminar] };
}
