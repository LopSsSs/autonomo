/**
 * Certificado electrónico para la remisión a la AEAT.
 *  - Se lee el .p12/.pfx con node-forge (admite los cifrados antiguos RC2/3DES de muchos certificados FNMT,
 *    que OpenSSL 3 ya no abre).
 *  - La contraseña del .p12 NO se guarda: solo se usa para abrirlo.
 *  - La clave privada y los certificados (PEM) se cifran con AES-256-GCM; la clave de cifrado está en la variable
 *    de entorno VERIFACTU_CLAVE_CERT (32 bytes en base64) y nunca en la base de datos.
 * Solo para el servidor.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import forge from "node-forge";

export type MaterialCert = { key: string; cert: string; ca: string[] };
export type InfoCert = {
  titularNif: string | null;
  titularNombre: string | null;
  emisor: string | null;
  numeroSerie: string;
  validoDesde: string;
  validoHasta: string;
};

export class ErrorCertificado extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "ErrorCertificado";
  }
}

type Campo = { name?: string; shortName?: string; type?: string; value?: unknown };
function attr(a: Campo[], ...claves: string[]): string | null {
  for (const k of claves) {
    const f = a.find((x) => x.shortName === k || x.name === k || x.type === k);
    if (f && typeof f.value === "string" && f.value.trim()) return f.value.trim();
  }
  return null;
}

/** NIF del titular: organizationIdentifier (2.5.4.97, «VATES-B12345678») en certificados de entidad, o serialNumber (2.5.4.5, «IDCES-12345678Z»). */
export function nifDeCertificado(subject: Campo[]): string | null {
  for (const v of [attr(subject, "2.5.4.97"), attr(subject, "serialNumber", "2.5.4.5")]) {
    if (!v) continue;
    const m = /([A-Z0-9]{9})$/i.exec(v.replace(/^(IDCES|VATES|NTRES)-/i, ""));
    if (m) return m[1].toUpperCase();
  }
  return null;
}

export function leerP12(p12: Buffer, password: string): { material: MaterialCert; info: InfoCert } {
  let pfx: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12.toString("binary")));
    pfx = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch {
    throw new ErrorCertificado("No se pudo abrir el certificado: compruebe el archivo (.p12/.pfx) y la contraseña");
  }
  const claves = [
    ...(pfx.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(pfx.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ].filter((b) => b.key);
  const certs = (pfx.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []).filter((b) => b.cert);
  if (!claves.length || !certs.length) throw new ErrorCertificado("El archivo no contiene una clave privada y su certificado");

  const key = claves[0].key as forge.pki.rsa.PrivateKey;
  const propio =
    certs.find((b) => {
      const pub = b.cert!.publicKey as forge.pki.rsa.PublicKey;
      return !!pub.n && !!key.n && pub.n.equals(key.n);
    }) ?? certs[0];
  const c = propio.cert!;
  const ahora = new Date();
  if (c.validity.notAfter < ahora) throw new ErrorCertificado(`El certificado caducó el ${c.validity.notAfter.toLocaleDateString("es-ES")}`);
  if (c.validity.notBefore > ahora) throw new ErrorCertificado("El certificado todavía no es válido");

  return {
    material: {
      key: forge.pki.privateKeyToPem(key),
      cert: forge.pki.certificateToPem(c),
      ca: certs.filter((b) => b !== propio).map((b) => forge.pki.certificateToPem(b.cert!)),
    },
    info: {
      titularNif: nifDeCertificado(c.subject.attributes as Campo[]),
      titularNombre: attr(c.subject.attributes as Campo[], "CN", "commonName"),
      emisor: attr(c.issuer.attributes as Campo[], "CN", "commonName", "O"),
      numeroSerie: c.serialNumber,
      validoDesde: c.validity.notBefore.toISOString(),
      validoHasta: c.validity.notAfter.toISOString(),
    },
  };
}

function claveCifrado(): Buffer {
  const b64 = process.env.VERIFACTU_CLAVE_CERT;
  if (!b64) throw new ErrorCertificado("Falta configurar VERIFACTU_CLAVE_CERT en el servidor");
  const k = Buffer.from(b64, "base64");
  if (k.length !== 32) throw new ErrorCertificado("VERIFACTU_CLAVE_CERT debe ser de 32 bytes en base64");
  return k;
}

/** Cifra el material (formato «v1:» + base64(iv[12] | etiqueta[16] | cifrado)). */
export function cifrarMaterial(m: MaterialCert, clave: Buffer = claveCifrado()): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", clave, iv);
  const datos = Buffer.concat([c.update(JSON.stringify(m), "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, c.getAuthTag(), datos]).toString("base64");
}

export function descifrarMaterial(cifrado: string, clave: Buffer = claveCifrado()): MaterialCert {
  if (!cifrado.startsWith("v1:")) throw new ErrorCertificado("Formato de certificado cifrado desconocido");
  const b = Buffer.from(cifrado.slice(3), "base64");
  try {
    const d = createDecipheriv("aes-256-gcm", clave, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")) as MaterialCert;
  } catch {
    throw new ErrorCertificado("No se pudo descifrar el certificado (¿ha cambiado VERIFACTU_CLAVE_CERT?)");
  }
}
