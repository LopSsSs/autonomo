/** Datos de EJEMPLO de «Piscinas» para el modo demo (solo desarrollo, en memoria). Nombres inventados. */
import { PASOS_ESTANDAR } from "@/lib/piscinas/checklist";

export function piscinasDemo(empresaId: string, anio: number): Record<string, Record<string, unknown>[]> {
  const obraId = "00000000-0000-4000-8000-0000000f0001";
  const creado = `${anio}-05-04T09:00:00Z`;
  const base = { empresa_id: empresaId, obra_id: obraId, created_at: creado };
  return {
    piscina_obras: [{
      id: obraId, empresa_id: empresaId, nombre: "Villa Ejemplo", direccion: "Calle Ficticia 12, Málaga", fecha: `${anio}-05-04`, forma: "rectangular",
      tipo_vaso: "Gresite", largo: 8, ancho: 4, profundidad: 1.5, volumen_m3: 48, volumen_origen: "medidas", estimacion: null, estado: "en_curso",
      caudal_m3h: 12, sal_objetivo_gl: 4, notas: "Datos de ejemplo.", created_at: creado,
    }],
    piscina_equipos: [{ ...base, id: "demo-equipo-1", tipo: "bomba", marca: "Marca Demo", modelo: "B-75", numero_serie: "SN-0001", fecha_instalacion: `${anio}-05-04`, notas: null }],
    piscina_pasos: PASOS_ESTANDAR.map((p, i) => ({ ...base, id: `demo-paso-${i}`, clave: p.clave, titulo: p.titulo, orden: i, datos: {}, completado_at: i < 2 ? creado : null })),
    piscina_partes: [{ ...base, id: "demo-parte-1", fecha: `${anio}-05-04`, horas: 6, trabajo: "Montaje de embellecedores y tubería de aspiración.", materiales: "Tubo PVC 63, 4 codos", incidencias: null }],
    piscina_averias: [], piscina_fotos: [], piscina_mensajes: [],
  };
}
