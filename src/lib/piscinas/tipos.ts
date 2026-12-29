/** Tipos y etiquetas de la pestaña «Piscinas». Módulo independiente del resto de la app. */
export const FORMAS = { rectangular: "Rectangular", ovalada: "Ovalada", rinon: "Riñón", libre: "Forma libre" } as const;
export type Forma = keyof typeof FORMAS;
export const ESTADOS = { pendiente: "Pendiente", en_curso: "En curso", terminada: "Terminada" } as const;
export type EstadoObra = keyof typeof ESTADOS;
export const TIPOS_EQUIPO = {
  bomba: "Bomba", filtro: "Filtro", clorador_salino: "Cloración salina", cuadro_electrico: "Cuadro eléctrico", otro: "Otro",
} as const;
export type TipoEquipo = keyof typeof TIPOS_EQUIPO;
export type Ambito = "general" | "cuadros";

export type Estimacion = {
  forma: Forma;
  largo: number;
  ancho: number;
  profundidad: number;
  volumenMin: number;
  volumenMax: number;
  conReferencia: boolean;
  observaciones: string;
};

export type Obra = {
  id: string; empresa_id: string; nombre: string; direccion: string | null; fecha: string;
  forma: Forma; tipo_vaso: string | null; largo: number | null; ancho: number | null; profundidad: number | null;
  volumen_m3: number | null; volumen_origen: "medidas" | "foto"; estimacion: Estimacion | null;
  estado: EstadoObra; caudal_m3h: number | null; sal_objetivo_gl: number; notas: string | null;
};
export type Equipo = {
  id: string; obra_id: string; tipo: TipoEquipo; marca: string | null; modelo: string | null;
  numero_serie: string | null; fecha_instalacion: string | null; notas: string | null;
};
export type DatosPaso = {
  presion_bar?: number; resultado?: "correcta" | "fugas"; sal_kg?: number; caudal_m3h?: number;
  valvulas?: "correctas" | "revisar";
};
export type Paso = {
  id: string; obra_id: string; clave: string | null; titulo: string; orden: number;
  completado_at: string | null; datos: DatosPaso;
};
export type Parte = {
  id: string; obra_id: string; fecha: string; horas: number | null; trabajo: string;
  materiales: string | null; incidencias: string | null;
};
export type Averia = { id: string; obra_id: string; fecha: string; sintoma: string; causa: string | null; solucion: string | null };
export type Foto = { id: string; obra_id: string; parte_id: string | null; ruta: string; created_at: string };
export type Mensaje = {
  id: string; obra_id: string | null; ambito: Ambito; rol: "usuario" | "asistente"; texto: string;
  foto_ruta: string | null; created_at: string;
};
