import { validarNif } from "@/lib/scanner/parse-ticket";
import { nulo, numForm } from "@/features/panel/comun";

export type TipoTercero = "cliente" | "proveedor" | "ambos";

export const TIPO_TERCERO_LABEL: Record<TipoTercero, string> = {
  cliente: "Cliente",
  proveedor: "Proveedor",
  ambos: "Cliente y proveedor",
};

/** Fila de `terceros`. */
export type Tercero = {
  id: string;
  empresa_id: string;
  tipo: TipoTercero;
  nif: string | null;
  nombre: string;
  nombre_comercial: string | null;
  email: string | null;
  telefono: string | null;
  persona_contacto: string | null;
  direccion: string | null;
  cp: string | null;
  ciudad: string | null;
  provincia: string | null;
  pais: string;
  condiciones_pago_dias: number;
  forma_pago: string | null;
  iban: string | null;
  recargo_equivalencia: boolean;
  notas: string | null;
  activo: boolean;
  created_at: string;
};

/** Fila de `v_cliente_360`. */
export type Cliente360 = {
  tercero_id: string;
  empresa_id: string;
  nombre: string;
  facturado: number;
  cobrado: number;
  pendiente: number;
  horas: number;
  horas_sin_facturar: number;
};

/** Formulario: todo texto para poder teclear libremente. */
export type FormTercero = {
  tipo: TipoTercero;
  nif: string;
  nombre: string;
  nombre_comercial: string;
  email: string;
  telefono: string;
  persona_contacto: string;
  direccion: string;
  cp: string;
  ciudad: string;
  provincia: string;
  pais: string;
  condiciones_pago_dias: string;
  forma_pago: string;
  iban: string;
  recargo_equivalencia: boolean;
  notas: string;
};

export function formVacio(tipo: TipoTercero = "cliente"): FormTercero {
  return {
    tipo, nif: "", nombre: "", nombre_comercial: "", email: "", telefono: "", persona_contacto: "",
    direccion: "", cp: "", ciudad: "", provincia: "", pais: "ES", condiciones_pago_dias: "30",
    forma_pago: "", iban: "", recargo_equivalencia: false, notas: "",
  };
}

export function formDesdeTercero(t: Tercero): FormTercero {
  return {
    tipo: t.tipo,
    nif: t.nif ?? "",
    nombre: t.nombre,
    nombre_comercial: t.nombre_comercial ?? "",
    email: t.email ?? "",
    telefono: t.telefono ?? "",
    persona_contacto: t.persona_contacto ?? "",
    direccion: t.direccion ?? "",
    cp: t.cp ?? "",
    ciudad: t.ciudad ?? "",
    provincia: t.provincia ?? "",
    pais: t.pais || "ES",
    condiciones_pago_dias: String(t.condiciones_pago_dias ?? 30),
    forma_pago: t.forma_pago ?? "",
    iban: t.iban ?? "",
    recargo_equivalencia: t.recargo_equivalencia,
    notas: t.notas ?? "",
  };
}

/** Compara un IBAN con el algoritmo mod-97 (ISO 13616). Acepta espacios y minúsculas. */
export function ibanValido(iban: string): boolean {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  if (s.startsWith("ES") && s.length !== 24) return false;
  const reordenado = s.slice(4) + s.slice(0, 4);
  let resto = 0;
  for (const c of reordenado) {
    const v = c >= "A" ? String(c.charCodeAt(0) - 55) : c;
    for (const d of v) resto = (resto * 10 + Number(d)) % 97;
  }
  return resto === 1;
}

export type ErroresForm = Partial<Record<keyof FormTercero, string>>;
export type AvisosForm = Partial<Record<keyof FormTercero, string>>;

/** Errores (impiden guardar) y avisos (no bloquean) del formulario. */
export function validarTercero(f: FormTercero): { errores: ErroresForm; avisos: AvisosForm } {
  const errores: ErroresForm = {};
  const avisos: AvisosForm = {};
  if (f.nombre.trim() === "") errores.nombre = "El nombre o razón social es obligatorio.";
  const dias = numForm(f.condiciones_pago_dias);
  if (dias === null || !Number.isInteger(dias) || dias < 0 || dias > 365) errores.condiciones_pago_dias = "Indica de 0 a 365 días.";
  if (f.email.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errores.email = "El correo no parece válido.";
  if (f.pais.trim().length !== 2) errores.pais = "Código de país de 2 letras (ES, FR…).";
  if (f.iban.trim() !== "" && !ibanValido(f.iban)) errores.iban = "El IBAN no es válido (revisa los dígitos).";
  if (f.cp.trim() !== "" && f.pais.toUpperCase() === "ES" && !/^\d{5}$/.test(f.cp.trim())) avisos.cp = "Los códigos postales españoles tienen 5 dígitos.";
  if (f.nif.trim() !== "" && f.pais.toUpperCase() === "ES" && !validarNif(f.nif).valido) {
    avisos.nif = "El NIF/CIF no supera la comprobación de la letra de control. Revísalo si es de España.";
  }
  return { errores, avisos };
}

/** Fila lista para insertar/actualizar en `terceros` (sin empresa_id ni id). */
export function filaDesdeForm(f: FormTercero) {
  return {
    tipo: f.tipo,
    nif: nulo(f.nif)?.replace(/\s+/g, "").toUpperCase() ?? null,
    nombre: f.nombre.trim(),
    nombre_comercial: nulo(f.nombre_comercial),
    email: nulo(f.email),
    telefono: nulo(f.telefono),
    persona_contacto: nulo(f.persona_contacto),
    direccion: nulo(f.direccion),
    cp: nulo(f.cp),
    ciudad: nulo(f.ciudad),
    provincia: nulo(f.provincia),
    pais: f.pais.trim().toUpperCase() || "ES",
    condiciones_pago_dias: Math.round(numForm(f.condiciones_pago_dias) ?? 30),
    forma_pago: nulo(f.forma_pago),
    iban: nulo(f.iban)?.replace(/\s+/g, "").toUpperCase() ?? null,
    recargo_equivalencia: f.recargo_equivalencia,
    notas: nulo(f.notas),
  };
}

/** Traduce errores conocidos de la BD a mensajes claros. */
export function mensajeErrorTercero(msg: string): string {
  if (/terceros_nif_uq|duplicate key/i.test(msg)) return "Ya tienes un contacto con ese NIF.";
  if (/foreign key|violates foreign key/i.test(msg)) return "No se puede eliminar: tiene documentos, proyectos, tareas o gastos asociados. Archívalo en su lugar.";
  return msg;
}
