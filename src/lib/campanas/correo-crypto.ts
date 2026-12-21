import crypto from "node:crypto";

function claveCifrado(): Buffer {
  const secreto =
    process.env.CAMPANA_SMTP_SECRET?.trim() ||
    process.env.VERIFACTU_CLAVE_CERT?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "autonomo-campana-local-key";
  return crypto.createHash("sha256").update(secreto).digest();
}

export function cifrarSecreto(texto: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", claveCifrado(), iv);
  const enc = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function descifrarSecreto(valor: string | null | undefined): string | null {
  if (!valor || !valor.startsWith("v1:")) return null;
  const [, ivB64, tagB64, encB64] = valor.split(":");
  if (!ivB64 || !tagB64 || !encB64) return null;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", claveCifrado(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const dec = Buffer.concat([decipher.update(Buffer.from(encB64, "base64")), decipher.final()]);
    return dec.toString("utf8");
  } catch {
    return null;
  }
}
