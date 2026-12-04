/**
 * Elige el proveedor de OCR con IA según las variables de entorno (solo servidor / scripts):
 *   OCR_PROVIDER=claude|gemini   (opcional, fuerza uno)
 *   ANTHROPIC_API_KEY / ANTHROPIC_OCR_MODEL   → Claude (de pago)
 *   GEMINI_API_KEY    / GEMINI_OCR_MODEL      → Gemini (capa gratuita)
 * Sin forzar: Claude si hay clave de Anthropic; si no, Gemini si hay clave de Gemini; si no, null (la app usa Tesseract).
 */
import { extraerConClaude, type OpcionesClaudeOcr, type ResultadoClaudeOcr } from "./claude-ocr";
import { extraerConGemini } from "./gemini-ocr";

export interface ProveedorOcr {
  nombre: "claude" | "gemini";
  clave: string;
  modelo?: string;
  extraer: (o: OpcionesClaudeOcr) => Promise<ResultadoClaudeOcr>;
}

type Env = Record<string, string | undefined>;

export function elegirProveedorOcr(env: Env = process.env): ProveedorOcr | null {
  const claude = env.ANTHROPIC_API_KEY?.trim();
  const gemini = env.GEMINI_API_KEY?.trim();
  const forzado = env.OCR_PROVIDER?.trim().toLowerCase();

  const usarClaude = (): ProveedorOcr | null =>
    claude ? { nombre: "claude", clave: claude, modelo: env.ANTHROPIC_OCR_MODEL?.trim() || undefined, extraer: extraerConClaude } : null;
  const usarGemini = (): ProveedorOcr | null =>
    gemini ? { nombre: "gemini", clave: gemini, modelo: env.GEMINI_OCR_MODEL?.trim() || undefined, extraer: extraerConGemini } : null;

  if (forzado === "gemini") return usarGemini();
  if (forzado === "claude") return usarClaude();
  return usarClaude() ?? usarGemini();
}
