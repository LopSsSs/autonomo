"use client";
import * as React from "react";
import { CheckCircle2, Eye, EyeOff, Mail, PlugZap, Save, ShieldCheck } from "lucide-react";
import { Badge, Button, ErrorBox, Field, Input, Panel, Textarea } from "@/components/glass";
import { useEmpresa } from "@/components/providers/empresa-provider";
import { SoloEscritura, usePuedeEscribir } from "@/components/solo-escritura";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg } from "@/features/panel/comun";
import {
  CONFIG_IONOS_VACIA,
  cargarConfigCorreoLocal,
  guardarConfigCorreoLocal,
  type ConfigCorreoIonos,
} from "@/lib/campanas/correo-config";

type Props = {
  onCambioConfig?: (configurada: boolean) => void;
};

export function ConfigCorreoIonosPanel({ onCambioConfig }: Props) {
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();
  const toast = useToast();

  const [cfg, setCfg] = React.useState<ConfigCorreoIonos>(CONFIG_IONOS_VACIA);
  const [password, setPassword] = React.useState("");
  const [verPass, setVerPass] = React.useState(false);
  const [avanzado, setAvanzado] = React.useState(false);
  const [cargando, setCargando] = React.useState(true);
  const [guardando, setGuardando] = React.useState(false);
  const [probando, setProbando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [avisoTabla, setAvisoTabla] = React.useState(false);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      setCargando(true);
      try {
        const r = await fetch(`/api/campanas/correo-config?empresaId=${encodeURIComponent(empresa.id)}`, {
          cache: "no-store",
        });
        const data = (await r.json()) as {
          configurada?: boolean;
          config?: ConfigCorreoIonos | null;
          tablaPendiente?: boolean;
        };
        if (!vivo) return;
        setAvisoTabla(Boolean(data.tablaPendiente));
        if (data.config) {
          setCfg(data.config);
          onCambioConfig?.(Boolean(data.configurada));
        } else {
          const local = cargarConfigCorreoLocal(empresa.id);
          if (local) {
            setCfg(local);
            onCambioConfig?.(Boolean(local.emailRemitente && local.tienePassword));
          } else {
            // Empresa nueva: formulario vacío con valores por defecto de IONOS (nunca el correo de otro usuario)
            setCfg({
              ...CONFIG_IONOS_VACIA,
              nombreRemitente: empresa.nombre_comercial || empresa.razon_social || "",
            });
            onCambioConfig?.(false);
          }
        }
      } catch {
        if (!vivo) return;
        const local = cargarConfigCorreoLocal(empresa.id);
        setCfg(local ?? { ...CONFIG_IONOS_VACIA, nombreRemitente: empresa.razon_social || "" });
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [empresa.id, empresa.nombre_comercial, empresa.razon_social, onCambioConfig]);

  async function enviar(probar: boolean) {
    if (!puedeEscribir) return;
    setError(null);
    const email = cfg.emailRemitente.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setError("Introduce tu dirección de correo IONOS (ej. hola@tudominio.es).");
      return;
    }
    if (!password.trim() && !cfg.tienePassword) {
      setError("Introduce la contraseña de tu cuenta de correo IONOS.");
      return;
    }

    if (probar) setProbando(true);
    else setGuardando(true);

    try {
      const r = await fetch("/api/campanas/correo-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empresaId: empresa.id,
          emailRemitente: email,
          nombreRemitente: cfg.nombreRemitente.trim(),
          smtpHost: cfg.smtpHost.trim() || "smtp.ionos.es",
          smtpPort: Number(cfg.smtpPort) || 587,
          smtpUser: (cfg.smtpUser.trim() || email).toLowerCase(),
          imapHost: cfg.imapHost.trim() || "imap.ionos.es",
          imapPort: Number(cfg.imapPort) || 993,
          imapUser: (cfg.imapUser.trim() || cfg.smtpUser.trim() || email).toLowerCase(),
          firma: cfg.firma,
          password: password.trim() || undefined,
          probar,
        }),
      });
      const data = (await r.json()) as {
        ok?: boolean;
        config?: ConfigCorreoIonos;
        tablaPendiente?: boolean;
        error?: string;
      };
      if (!r.ok || !data.ok || !data.config) {
        throw new Error(data.error || "No se pudo guardar la configuración");
      }
      setCfg(data.config);
      guardarConfigCorreoLocal(empresa.id, data.config);
      setAvisoTabla(Boolean(data.tablaPendiente));
      setPassword("");
      onCambioConfig?.(Boolean(data.config.emailRemitente && data.config.tienePassword));
      toast.ok(probar ? "Conexión IONOS (SMTP + IMAP) verificada y guardada" : "Correo IONOS guardado correctamente");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setProbando(false);
      setGuardando(false);
    }
  }

  const configurada = Boolean(cfg.emailRemitente && cfg.tienePassword);

  return (
    <Panel className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-orange-300" aria-hidden />
            <h2 className="text-lg font-semibold">Cuenta de correo IONOS para campañas</h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Cada cuenta registrada debe configurar su propio correo IONOS (SMTP para enviar y IMAP para leer respuestas y PDFs). Tus credenciales son privadas para esta empresa.
          </p>
        </div>
        {configurada ? (
          <Badge tone="ok">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {cfg.verificadoAt ? "IONOS verificado" : "Configurado"}
          </Badge>
        ) : (
          <Badge tone="warn">Pendiente de configurar</Badge>
        )}
      </div>

      {error && <ErrorBox message={error} />}

      {avisoTabla && (
        <div className="rounded-2xl border border-orange-400/30 bg-orange-500/10 px-3.5 py-2.5 text-xs text-orange-100">
          Nota técnica: aplica la migración <code>0033_campana_correo_ionos.sql</code> en Supabase para sincronizar esta cuenta entre dispositivos. Mientras tanto se guarda en este navegador.
        </div>
      )}

      {cargando ? (
        <div className="py-4 text-xs text-muted-foreground">Cargando configuración de correo…</div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email IONOS (remitente) *" hint="Dirección desde la que saldrán tus campañas">
              <Input
                type="email"
                autoComplete="off"
                placeholder="hola@tudominio.es"
                disabled={!puedeEscribir}
                value={cfg.emailRemitente}
                onChange={(e) => {
                  const val = e.target.value;
                  setCfg((p) => ({
                    ...p,
                    emailRemitente: val,
                    smtpUser: p.smtpUser === p.emailRemitente || !p.smtpUser ? val : p.smtpUser,
                    imapUser: p.imapUser === p.emailRemitente || !p.imapUser ? val : p.imapUser,
                  }));
                }}
              />
            </Field>

            <Field label="Nombre del remitente" hint="Cómo te verán los destinatarios">
              <Input
                placeholder="Tu nombre o empresa"
                disabled={!puedeEscribir}
                value={cfg.nombreRemitente}
                onChange={(e) => setCfg((p) => ({ ...p, nombreRemitente: e.target.value }))}
              />
            </Field>

            <Field
              label={cfg.tienePassword ? "Contraseña IONOS (dejar vacía para mantener la guardada)" : "Contraseña de tu correo IONOS *"}
              hint="Se cifra con AES-256 en el servidor; nunca se muestra de nuevo"
            >
              <div className="relative">
                <Input
                  type={verPass ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder={cfg.tienePassword ? "•••••••• (guardada)" : "Contraseña de tu buzón IONOS"}
                  disabled={!puedeEscribir}
                  className="pr-10"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setVerPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-white"
                  aria-label={verPass ? "Ocultar contraseña" : "Mostrar contraseña"}
                >
                  {verPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            <Field label="Firma de tus correos (opcional)">
              <Textarea
                rows={2}
                placeholder={"Un saludo,\nTu nombre · Teléfono"}
                disabled={!puedeEscribir}
                value={cfg.firma}
                onChange={(e) => setCfg((p) => ({ ...p, firma: e.target.value }))}
              />
            </Field>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => setAvanzado((a) => !a)}
              className="text-xs text-muted-foreground underline-offset-4 hover:text-white hover:underline"
            >
              {avanzado ? "Ocultar servidores SMTP / IMAP" : `Servidores: ${cfg.smtpHost}:${cfg.smtpPort} · ${cfg.imapHost}:${cfg.imapPort} (editar)`}
            </button>
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /> TLS obligatorio
            </span>
          </div>

          {avanzado && (
            <div className="grid gap-3 rounded-2xl border border-white/10 bg-black/20 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Servidor SMTP">
                <Input
                  disabled={!puedeEscribir}
                  value={cfg.smtpHost}
                  onChange={(e) => setCfg((p) => ({ ...p, smtpHost: e.target.value }))}
                />
              </Field>
              <Field label="Puerto SMTP">
                <Input
                  type="number"
                  disabled={!puedeEscribir}
                  value={cfg.smtpPort}
                  onChange={(e) => setCfg((p) => ({ ...p, smtpPort: Number(e.target.value) || 587 }))}
                />
              </Field>
              <Field label="Servidor IMAP">
                <Input
                  disabled={!puedeEscribir}
                  value={cfg.imapHost}
                  onChange={(e) => setCfg((p) => ({ ...p, imapHost: e.target.value }))}
                />
              </Field>
              <Field label="Puerto IMAP">
                <Input
                  type="number"
                  disabled={!puedeEscribir}
                  value={cfg.imapPort}
                  onChange={(e) => setCfg((p) => ({ ...p, imapPort: Number(e.target.value) || 993 }))}
                />
              </Field>
              <Field label="Usuario SMTP" className="sm:col-span-2">
                <Input
                  disabled={!puedeEscribir}
                  value={cfg.smtpUser}
                  onChange={(e) => setCfg((p) => ({ ...p, smtpUser: e.target.value }))}
                />
              </Field>
              <Field label="Usuario IMAP" className="sm:col-span-2">
                <Input
                  disabled={!puedeEscribir}
                  value={cfg.imapUser}
                  onChange={(e) => setCfg((p) => ({ ...p, imapUser: e.target.value }))}
                />
              </Field>
            </div>
          )}

          <SoloEscritura>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                icon={<PlugZap className="h-4 w-4" />}
                loading={probando}
                disabled={guardando}
                onClick={() => void enviar(true)}
              >
                Probar conexión IONOS y guardar
              </Button>
              <Button
                icon={<Save className="h-4 w-4" />}
                loading={guardando}
                disabled={probando}
                onClick={() => void enviar(false)}
              >
                Guardar sin probar
              </Button>
            </div>
          </SoloEscritura>
        </div>
      )}
    </Panel>
  );
}
