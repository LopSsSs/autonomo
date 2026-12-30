/**
 * Autenticación biométrica local (WebAuthn: huella dactilar, Face ID o Windows Hello).
 *
 * - Usa el autenticador de plataforma del dispositivo (`authenticatorAttachment: "platform"`,
 *   `userVerification: "required"`).
 * - Solo guarda en `localStorage` el identificador público de la credencial, el `userId`,
 *   el correo y el proveedor de acceso: nunca contraseñas ni tokens en claro.
 * - El estado de desbloqueo de la sesión actual vive en `sessionStorage`, de modo que
 *   al cerrar y volver a abrir la app en el móvil se vuelve a pedir la huella.
 */

export type ProveedorAcceso = "google" | "email";

export interface ConfigBiometria {
  credentialId: string;
  userId: string;
  email: string;
  provider: ProveedorAcceso;
  activadaEn: string;
}

const CLAVE_CONFIG = "autonomo:biometria:v1";
const CLAVE_SESION_OK = "autonomo:biometria:desbloqueada";
const CLAVE_AVISO_DESCARTADO = "autonomo:biometria:aviso-oculto";

function bytesABase64Url(bytes: Uint8Array): string {
  let binario = "";
  for (let i = 0; i < bytes.length; i++) {
    binario += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlABytes(valor: string): Uint8Array<ArrayBuffer> {
  const limpio = valor.replace(/-/g, "+").replace(/_/g, "/");
  const relleno = limpio.length % 4 === 0 ? "" : "=".repeat(4 - (limpio.length % 4));
  const binario = atob(limpio + relleno);
  const buffer = new ArrayBuffer(binario.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }
  return bytes;
}

function retoAleatorio(longitud = 32): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(longitud);
  const bytes = new Uint8Array(buffer);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** Error lanzado cuando el usuario cancela o el navegador exige un toque antes de abrir el sensor. */
export class ErrorCancelacionBiometria extends Error {
  constructor(mensaje = "Verificación cancelada. Pulsa para volver a intentarlo.") {
    super(mensaje);
    this.name = "ErrorCancelacionBiometria";
  }
}

export function esCancelacionBiometria(err: unknown): boolean {
  return err instanceof ErrorCancelacionBiometria;
}

/** Comprobación síncrona de que el navegador admite WebAuthn sobre HTTPS (sin esperar consulta al SO). */
export function soporteWebAuthn(): boolean {
  if (typeof window === "undefined") return false;
  if (!window.isSecureContext) return false;
  return typeof PublicKeyCredential !== "undefined";
}

/** Comprueba si el navegador y el dispositivo soportan huella / Face ID (autenticador de plataforma). */
export async function biometriaDisponible(): Promise<boolean> {
  if (!soporteWebAuthn()) return false;
  if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

interface PasswordCredentialConstructor {
  new (data: { id: string; password: string; name?: string }): Credential;
}

/**
 * Guarda la credencial en el gestor seguro del navegador/móvil (PasswordCredential API).
 * Nunca se almacena ninguna contraseña en `localStorage` ni en código de la app.
 */
export async function guardarCredencialNavegador(email: string, password: string): Promise<void> {
  if (typeof window === "undefined") return;
  const w = window as unknown as { PasswordCredential?: PasswordCredentialConstructor };
  if (!w.PasswordCredential || !navigator.credentials?.store) return;
  try {
    const cred = new w.PasswordCredential({ id: email, password, name: email });
    await navigator.credentials.store(cred);
  } catch {
    /* navegador no permite guardar o el usuario lo rechazó */
  }
}

/** Lee la configuración biométrica guardada en este dispositivo, si existe y es válida. */
export function leerConfigBiometria(): ConfigBiometria | null {
  if (typeof window === "undefined") return null;
  try {
    const bruto = window.localStorage.getItem(CLAVE_CONFIG);
    if (!bruto) return null;
    const parsed = JSON.parse(bruto) as Partial<ConfigBiometria>;
    if (
      typeof parsed.credentialId !== "string" ||
      typeof parsed.userId !== "string" ||
      typeof parsed.email !== "string" ||
      (parsed.provider !== "google" && parsed.provider !== "email")
    ) {
      return null;
    }
    return {
      credentialId: parsed.credentialId,
      userId: parsed.userId,
      email: parsed.email,
      provider: parsed.provider,
      activadaEn: typeof parsed.activadaEn === "string" ? parsed.activadaEn : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/** Elimina la configuración biométrica de este dispositivo. */
export function desactivarBiometria(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CLAVE_CONFIG);
    window.sessionStorage.removeItem(CLAVE_SESION_OK);
  } catch {
    /* entorno sin almacenamiento */
  }
}

/** Marca la sesión actual como desbloqueada por huella (se limpia al cerrar la pestaña/PWA). */
export function marcarSesionDesbloqueada(userId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(CLAVE_SESION_OK, userId);
  } catch {
    /* entorno sin sessionStorage */
  }
}

/** Limpia el desbloqueo biométrico de la sesión actual (p. ej. al bloquear manualmente o cerrar sesión). */
export function bloquearSesionBiometrica(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(CLAVE_SESION_OK);
  } catch {
    /* entorno sin sessionStorage */
  }
}

/** Indica si la sesión actual ya ha pasado la verificación biométrica para `userId`. */
export function sesionBiometricaDesbloqueada(userId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(CLAVE_SESION_OK) === userId;
  } catch {
    return false;
  }
}

export function avisoBiometriaDescartado(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(CLAVE_AVISO_DESCARTADO) === "1";
  } catch {
    return true;
  }
}

export function descartarAvisoBiometria(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLAVE_AVISO_DESCARTADO, "1");
  } catch {
    /* noop */
  }
}

/**
 * Registra la huella / Face ID del dispositivo actual para el usuario autenticado.
 * Lanza un error legible en español si el usuario cancela o el dispositivo no lo admite.
 */
export async function activarBiometria(datos: {
  userId: string;
  email: string;
  provider: ProveedorAcceso;
}): Promise<ConfigBiometria> {
  const disponible = await biometriaDisponible();
  if (!disponible) {
    throw new Error("Este dispositivo o navegador no permite acceso con huella o Face ID.");
  }

  const userBytes = new TextEncoder().encode(datos.userId);
  const userIdBuffer = new ArrayBuffer(userBytes.length);
  new Uint8Array(userIdBuffer).set(userBytes);

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: retoAleatorio(32),
    rp: {
      name: "Autónomo",
      id: window.location.hostname,
    },
    user: {
      id: new Uint8Array(userIdBuffer),
      name: datos.email,
      displayName: datos.email,
    },
    pubKeyCredParams: [
      { type: "public-key", alg: -7 }, // ES256
      { type: "public-key", alg: -257 }, // RS256
    ],
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
      residentKey: "preferred",
    },
    timeout: 60_000,
    attestation: "none",
  };

  try {
    const credencial = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!credencial) {
      throw new Error("No se completó el registro biométrico.");
    }
    const config: ConfigBiometria = {
      credentialId: bytesABase64Url(new Uint8Array(credencial.rawId)),
      userId: datos.userId,
      email: datos.email,
      provider: datos.provider,
      activadaEn: new Date().toISOString(),
    };
    window.localStorage.setItem(CLAVE_CONFIG, JSON.stringify(config));
    marcarSesionDesbloqueada(datos.userId);
    return config;
  } catch (err) {
    if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "AbortError")) {
      throw new Error("Registro cancelado. Vuelve a intentarlo cuando quieras activar la huella.");
    }
    if (err instanceof Error) throw err;
    throw new Error("No se pudo activar el acceso con huella en este dispositivo.");
  }
}

/**
 * Solicita al sistema operativo la verificación de huella / Face ID para la credencial guardada.
 * Devuelve la configuración verificada si el usuario supera la comprobación biométrica.
 */
export async function verificarBiometria(config?: ConfigBiometria | null): Promise<ConfigBiometria> {
  const actual = config ?? leerConfigBiometria();
  if (!actual) {
    throw new Error("No hay ninguna huella activada en este dispositivo.");
  }
  if (!soporteWebAuthn()) {
    throw new Error("Este dispositivo no permite verificación biométrica en este navegador.");
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: retoAleatorio(32),
    rpId: window.location.hostname,
    userVerification: "required",
    timeout: 60_000,
    allowCredentials: [
      {
        type: "public-key",
        id: base64UrlABytes(actual.credentialId),
        transports: ["internal", "hybrid"],
      },
    ],
  };

  try {
    const asercion = await navigator.credentials.get({ publicKey });
    if (!asercion) {
      throw new Error("No se pudo verificar tu huella.");
    }
    marcarSesionDesbloqueada(actual.userId);
    return actual;
  } catch (err) {
    if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "AbortError")) {
      throw new ErrorCancelacionBiometria();
    }
    if (err instanceof DOMException && err.name === "InvalidStateError") {
      throw new Error("La huella guardada ya no es válida en este dispositivo. Vuelve a activarla en Ajustes.");
    }
    if (err instanceof Error) throw err;
    throw new Error("No se pudo comprobar tu huella.");
  }
}

/** Determina si la sesión actual entró con Google o con correo/contraseña. */
export function detectarProveedorDesdeIdentidades(identities?: { provider?: string }[] | null, appProvider?: unknown): ProveedorAcceso {
  if (appProvider === "google") return "google";
  if (identities?.some((i) => i.provider === "google")) return "google";
  return "email";
}
