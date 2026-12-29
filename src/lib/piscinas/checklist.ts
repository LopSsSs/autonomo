/** Pasos estándar de instalación y puesta en marcha. Se copian a cada obra al crearla. */
export type CampoPaso = "presion" | "resultado" | "sal" | "caudal" | "valvulas";

export const PASOS_ESTANDAR: { clave: string; titulo: string; campos: CampoPaso[] }[] = [
  { clave: "embellecedores", titulo: "Embellecedores interiores montados y sellados", campos: [] },
  { clave: "tuberia", titulo: "Tubería de impulsión y aspiración instalada", campos: [] },
  { clave: "prueba_presion", titulo: "Prueba de presión / estanqueidad realizada", campos: ["presion", "resultado"] },
  { clave: "filtracion", titulo: "Filtración montada y purgada", campos: [] },
  { clave: "equipo_sal", titulo: "Equipo de sal instalado y célula calibrada", campos: [] },
  { clave: "sal", titulo: "Sal añadida según volumen", campos: ["sal"] },
  { clave: "puesta_marcha", titulo: "Puesta en marcha: presión del filtro, caudal y válvulas", campos: ["presion", "caudal", "valvulas"] },
  { clave: "entrega", titulo: "Fotos finales y entrega al cliente", campos: [] },
];

export const camposDe = (clave: string | null): CampoPaso[] => PASOS_ESTANDAR.find((p) => p.clave === clave)?.campos ?? [];
