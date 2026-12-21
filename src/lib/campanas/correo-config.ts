/** Tipos, valores por defecto de IONOS y validación de la configuración de correo por empresa. */

export type ConfigCorreoIonos = {
  emailRemitente: string;
  nombreRemitente: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  imapHost: string;
  imapPort: number;
  imapUser: string;
  firma: string;
  tienePassword: boolean;
  verificadoAt: string | null;
};

export const CONFIG_IONOS_VACIA: ConfigCorreoIonos = {
  emailRemitente: "",
  nombreRemitente: "",
  smtpHost: "smtp.ionos.es",
  smtpPort: 587,
  smtpUser: "",
  imapHost: "imap.ionos.es",
  imapPort: 993,
  imapUser: "",
  firma: "",
  tienePassword: false,
  verificadoAt: null,
};

const CLAVE_LOCAL = "autonomo_campana_ionos_v1_";

/** Lee respaldo local (sin contraseña) aislado por empresa_id. */
export function cargarConfigCorreoLocal(empresaId: string): ConfigCorreoIonos | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CLAVE_LOCAL + empresaId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConfigCorreoIonos>;
    if (!parsed.emailRemitente) return null;
    return { ...CONFIG_IONOS_VACIA, ...parsed };
  } catch {
    return null;
  }
}

/** Guarda copia local (sin contraseña) aislada por empresa_id. */
export function guardarConfigCorreoLocal(empresaId: string, cfg: ConfigCorreoIonos): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLAVE_LOCAL + empresaId, JSON.stringify(cfg));
  } catch {
    // noop
  }
}
