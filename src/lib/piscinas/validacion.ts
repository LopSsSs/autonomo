/** Validación de formularios de «Piscinas». Los números llegan como texto y admiten coma decimal. */
import { z } from "zod";
import { camposDe } from "./checklist";
import type { DatosPaso } from "./tipos";

const vacioANull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : (v ?? null));
const aNumero = (v: unknown) => {
  const x = vacioANull(v);
  if (typeof x !== "string") return x ?? null;
  const n = Number(x.trim().replace(",", "."));
  return Number.isFinite(n) ? n : x;
};
const texto = z.preprocess((v) => (typeof v === "string" ? v.trim() || null : (v ?? null)), z.string().max(4000, "Texto demasiado largo").nullable());
const obligatorio = (msg: string, max = 4000) => z.string({ required_error: msg }).trim().min(1, msg).max(max, "Texto demasiado largo");
const numero = (etiqueta: string, max: number, min = 0.01) =>
  z.preprocess(
    aNumero,
    z.number({ invalid_type_error: `${etiqueta}: escribe un número válido` })
      .min(min, `${etiqueta}: debe ser como mínimo ${String(min).replace(".", ",")}`)
      .max(max, `${etiqueta}: el máximo es ${max}`)
      .nullable(),
  );
const fecha = (msg: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, msg);
const fechaOpcional = z.preprocess(vacioANull, fecha("Fecha no válida").nullable());

export const esquemaObra = z.object({
  nombre: obligatorio("Pon el nombre del cliente o de la obra", 160),
  direccion: texto,
  fecha: fecha("Indica la fecha"),
  forma: z.enum(["rectangular", "ovalada", "rinon", "libre"]),
  tipo_vaso: texto,
  largo: numero("Largo", 100),
  ancho: numero("Ancho", 100),
  profundidad: numero("Profundidad media", 10),
  estado: z.enum(["pendiente", "en_curso", "terminada"]),
  caudal_m3h: numero("Caudal de la bomba", 500),
  sal_objetivo_gl: z.preprocess((v) => aNumero(v) ?? 4, z.number({ invalid_type_error: "Sal objetivo: escribe un número válido" }).min(0.1, "Sal objetivo: demasiado baja").max(40, "Sal objetivo: el máximo es 40 g/L")),
  notas: texto,
});
export type ObraValidada = z.infer<typeof esquemaObra>;

export const esquemaEquipo = z.object({
  tipo: z.enum(["bomba", "filtro", "clorador_salino", "cuadro_electrico", "otro"]),
  marca: texto, modelo: texto, numero_serie: texto, fecha_instalacion: fechaOpcional, notas: texto,
});
export const esquemaParte = z.object({
  fecha: fecha("Indica la fecha de la visita"),
  horas: numero("Horas", 24, 0),
  trabajo: obligatorio("Describe el trabajo realizado"),
  materiales: texto, incidencias: texto,
});
export const esquemaAveria = z.object({
  fecha: fecha("Indica la fecha"),
  sintoma: obligatorio("Describe el síntoma"),
  causa: texto, solucion: texto,
});

const esquemaDatosPaso = z.object({
  presion_bar: numero("Presión (bar)", 20, 0),
  resultado: z.preprocess(vacioANull, z.enum(["correcta", "fugas"]).nullable()),
  sal_kg: numero("Sal (kg)", 20000, 0),
  caudal_m3h: numero("Caudal (m³/h)", 500),
  valvulas: z.preprocess(vacioANull, z.enum(["correctas", "revisar"]).nullable()),
});

/** Datos de un paso, solo con los campos que le corresponden. La prueba de presión exige presión y resultado. */
export function validarDatosPaso(clave: string | null, crudo: Record<string, unknown>, alCompletar: boolean): { datos?: DatosPaso; error?: string } {
  const r = esquemaDatosPaso.safeParse(crudo);
  if (!r.success) return { error: primerError(r.error) };
  const campos = camposDe(clave);
  const d = r.data;
  const datos: DatosPaso = {
    ...(campos.includes("presion") && d.presion_bar !== null ? { presion_bar: d.presion_bar } : {}),
    ...(campos.includes("resultado") && d.resultado ? { resultado: d.resultado } : {}),
    ...(campos.includes("sal") && d.sal_kg !== null ? { sal_kg: d.sal_kg } : {}),
    ...(campos.includes("caudal") && d.caudal_m3h !== null ? { caudal_m3h: d.caudal_m3h } : {}),
    ...(campos.includes("valvulas") && d.valvulas ? { valvulas: d.valvulas } : {}),
  };
  if (alCompletar && clave === "prueba_presion" && (datos.presion_bar === undefined || !datos.resultado)) {
    return { error: "Anota la presión y el resultado antes de marcar la prueba." };
  }
  return { datos };
}

export const primerError = (e: z.ZodError) => e.issues[0]?.message ?? "Datos no válidos";
