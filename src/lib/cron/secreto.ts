import { createHash, timingSafeEqual } from "node:crypto";

/**
 * ¿La cabecera «Authorization: Bearer …» trae el secreto del cron? Comparación en tiempo constante:
 * se comparan los SHA-256 (misma longitud siempre), así ni el contenido ni la longitud del secreto se filtran por tiempo.
 * Sin secreto configurado (o con menos de 32 caracteres) siempre devuelve false.
 */
export function secretoCronValido(cabecera: string | null, esperado: string | undefined): boolean {
  if (!esperado || esperado.length < 32) return false;
  const recibido = (cabecera ?? "").replace(/^Bearer\s+/i, "");
  if (!recibido) return false;
  const a = createHash("sha256").update(recibido).digest();
  const b = createHash("sha256").update(esperado).digest();
  return timingSafeEqual(a, b);
}
