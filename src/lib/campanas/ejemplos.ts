/**
 * Ejemplos de aprendizaje de la IA de respuestas: reglas compartidas por la app (formulario «Enséñale a contestar»)
 * y por el trabajador (ejemplos que saca solo del buzón y de tus respuestas enviadas).
 */

/** Los ejemplos no guardan teléfonos ni correos de otras personas (la IA podría repetirlos a otro cliente). */
export function anonimizarEjemplo(texto: string): string {
  return String(texto || "")
    .replace(/[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi, "[email]")
    .replace(/(\+?\d[\d\s.-]{7,}\d)/g, "[teléfono]");
}

/** Protocolo de Decenal: nada de precios. Un ejemplo con importes enseñaría a la IA a darlos. */
export function contieneImportes(texto: string): boolean {
  return /€|\b\d[\d.,]*\s?(eur|euros?)\b/i.test(String(texto || ""));
}

/** Misma huella que calcula la base de datos al guardar un ejemplo: sha256 hexadecimal de «cliente|respuesta». */
export async function huellaEjemplo(cliente: string, respuesta: string): Promise<string> {
  const datos = new TextEncoder().encode(`${cliente}|${respuesta}`);
  const resumen = await crypto.subtle.digest("SHA-256", datos);
  return Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, "0")).join("");
}
