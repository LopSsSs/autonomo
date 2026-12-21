"use client";
import * as React from "react";
import { Fingerprint, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { Badge, Button, Card, ErrorBox } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import {
  activarBiometria,
  biometriaDisponible,
  bloquearSesionBiometrica,
  desactivarBiometria,
  detectarProveedorDesdeIdentidades,
  leerConfigBiometria,
  verificarBiometria,
  type ConfigBiometria,
} from "@/lib/auth/biometria";

/** Pestaña de Seguridad y acceso biométrico en Ajustes. */
export function SeguridadTab() {
  const { userId, email } = useEmpresa();
  const sb = useSupabase();
  const toast = useToast();

  const [soportada, setSoportada] = React.useState<boolean | null>(null);
  const [config, setConfig] = React.useState<ConfigBiometria | null>(null);
  const [cargando, setCargando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let activo = true;
    setConfig(leerConfigBiometria());
    biometriaDisponible().then((ok) => {
      if (activo) setSoportada(ok);
    });
    return () => {
      activo = false;
    };
  }, []);

  const activaParaEstaCuenta = Boolean(config && config.userId === userId);

  async function activar() {
    setError(null);
    setCargando(true);
    try {
      const { data } = await sb.auth.getUser();
      const provider = detectarProveedorDesdeIdentidades(data.user?.identities, data.user?.app_metadata?.provider);
      const nueva = await activarBiometria({ userId, email, provider });
      setConfig(nueva);
      toast.ok("Acceso con huella / Face ID activado en este dispositivo");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo activar la huella.");
    } finally {
      setCargando(false);
    }
  }

  async function probar() {
    if (!config) return;
    setError(null);
    setCargando(true);
    try {
      await verificarBiometria(config);
      toast.ok("Huella verificada correctamente");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo verificar la huella.");
    } finally {
      setCargando(false);
    }
  }

  function quitar() {
    desactivarBiometria();
    setConfig(null);
    toast.ok("Acceso con huella desactivado en este dispositivo");
  }

  function bloquearAhora() {
    bloquearSesionBiometrica();
    window.location.reload();
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-naranja-500/15 text-naranja-300">
              <Fingerprint className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">Acceso con huella / Face ID</h2>
                {activaParaEstaCuenta ? (
                  <Badge tone="ok">Activada en este dispositivo</Badge>
                ) : (
                  <Badge tone="neutral">No activada</Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Usa la huella o el reconocimiento facial de tu móvil para desbloquear la app sin escribir correo ni contraseña.
              </p>
            </div>
          </div>
        </div>

        <ErrorBox message={error} />

        {soportada === false ? (
          <p className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            Este navegador o dispositivo no dispone de sensor biométrico compatible (requiere HTTPS y móvil con huella/Face ID o PC con Windows Hello / Touch ID).
          </p>
        ) : activaParaEstaCuenta ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="glass" icon={<ShieldCheck className="h-4 w-4" />} loading={cargando} onClick={probar}>
              Probar huella
            </Button>
            <Button type="button" variant="glass" icon={<Lock className="h-4 w-4" />} onClick={bloquearAhora}>
              Bloquear ahora
            </Button>
            <Button type="button" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={quitar}>
              Desactivar huella
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="primary"
            icon={<Fingerprint className="h-4 w-4" />}
            loading={cargando}
            disabled={soportada === null}
            onClick={activar}
          >
            Activar huella / Face ID en este dispositivo
          </Button>
        )}
      </Card>

      <Card className="space-y-2">
        <h2 className="font-semibold">Tu cuenta y aislamiento de datos</h2>
        <p className="text-sm text-muted-foreground">
          Has iniciado sesión como <span className="font-medium text-white">{email}</span>. Cada correo registrado tiene su propia empresa y base de datos aislada mediante RLS: nunca se mezclan facturas, gastos ni clientes entre usuarios distintos.
        </p>
      </Card>
    </div>
  );
}
