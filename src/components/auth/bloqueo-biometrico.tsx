"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, LogOut, X } from "lucide-react";
import { Button, ErrorBox } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { purgarCache } from "@/lib/cache-vistas";
import { MODO_DEMO } from "@/lib/demo/modo";
import {
  activarBiometria,
  avisoBiometriaDescartado,
  biometriaDisponible,
  bloquearSesionBiometrica,
  descartarAvisoBiometria,
  detectarProveedorDesdeIdentidades,
  esCancelacionBiometria,
  leerConfigBiometria,
  sesionBiometricaDesbloqueada,
  verificarBiometria,
  type ConfigBiometria,
} from "@/lib/auth/biometria";

/**
 * Capa de protección biométrica para móvil / PWA:
 * 1. Si el usuario actual tiene huella / Face ID activada en este dispositivo y acaba de abrir la app
 *    (nueva sesión de pestaña/PWA), bloquea la pantalla hasta superar la huella.
 * 2. Si el dispositivo soporta huella pero aún no está activada, muestra un aviso discreto (descartable)
 *    para activarla en un toque.
 */
export function BloqueoBiometrico() {
  const { userId, email, empresa } = useEmpresa();
  const sb = useSupabase();
  const toast = useToast();
  const router = useRouter();

  const [bloqueado, setBloqueado] = React.useState(false);
  const [config, setConfig] = React.useState<ConfigBiometria | null>(null);
  const [verificando, setVerificando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [mostrarAviso, setMostrarAviso] = React.useState(false);
  const [activando, setActivando] = React.useState(false);
  const autoLanzadoRef = React.useRef(false);

  const ejecutarVerificacion = React.useCallback(async (cfg: ConfigBiometria, automatico: boolean) => {
    setError(null);
    setVerificando(true);
    try {
      await verificarBiometria(cfg);
      setBloqueado(false);
    } catch (err) {
      if (automatico && esCancelacionBiometria(err)) {
        // Algunos navegadores móviles exigen un toque para abrir el sensor o el usuario cerró el diálogo:
        // dejamos la pantalla lista con el botón grande de huella sin mostrar error alarmante.
        return;
      }
      setError(err instanceof Error ? err.message : "No se pudo verificar tu huella.");
    } finally {
      setVerificando(false);
    }
  }, []);

  React.useEffect(() => {
    if (MODO_DEMO) return;
    let activo = true;
    const guardada = leerConfigBiometria();
    if (guardada && guardada.userId === userId) {
      setConfig(guardada);
      if (!sesionBiometricaDesbloqueada(userId)) {
        setBloqueado(true);
        if (!autoLanzadoRef.current) {
          autoLanzadoRef.current = true;
          void ejecutarVerificacion(guardada, true);
        }
      }
      return;
    }
    if (!avisoBiometriaDescartado()) {
      biometriaDisponible().then((ok) => {
        if (activo && ok) setMostrarAviso(true);
      });
    }
    return () => {
      activo = false;
    };
  }, [userId, ejecutarVerificacion]);

  function desbloquear() {
    if (!config || verificando) return;
    void ejecutarVerificacion(config, false);
  }

  async function cambiarCuenta() {
    purgarCache();
    bloquearSesionBiometrica();
    await sb.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function activarDesdeAviso() {
    setActivando(true);
    try {
      const { data } = await sb.auth.getUser();
      const provider = detectarProveedorDesdeIdentidades(data.user?.identities, data.user?.app_metadata?.provider);
      const nueva = await activarBiometria({ userId, email, provider });
      setConfig(nueva);
      setMostrarAviso(false);
      toast.ok("Huella / Face ID activada en este dispositivo");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo activar la huella.");
    } finally {
      setActivando(false);
    }
  }

  function ocultarAviso() {
    descartarAvisoBiometria();
    setMostrarAviso(false);
  }

  if (bloqueado && config) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Desbloqueo biométrico"
        className="fixed inset-0 z-[90] grid place-items-center bg-black/80 px-4 backdrop-blur-xl"
      >
        <div className="glass-xl w-full max-w-sm space-y-5 text-center">
          <span className="logo-chico mx-auto !h-16 !w-12" />
          <div>
            <h2 className="font-display text-2xl tracking-tight">Desbloquea tu sesión</h2>
            <p className="mt-1 text-sm font-medium">{empresa.razon_social}</p>
            <p className="text-xs text-muted-foreground">{email}</p>
          </div>
          <button
            type="button"
            onClick={desbloquear}
            disabled={verificando}
            aria-label="Coloca tu huella para desbloquear"
            className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-naranja-400/40 bg-naranja-500/15 text-naranja-300 transition hover:scale-105 hover:bg-naranja-500/25 active:scale-95 disabled:opacity-80"
          >
            <Fingerprint className={verificando ? "h-10 w-10 animate-pulse" : "h-10 w-10"} />
          </button>
          <p className="text-xs text-muted-foreground">
            {verificando ? "Coloca tu huella en el sensor del móvil…" : "Toca el icono o el botón para desbloquear con tu huella."}
          </p>
          <ErrorBox message={error} />
          <Button
            type="button"
            variant="primary"
            loading={verificando}
            icon={<Fingerprint className="h-5 w-5" />}
            onClick={desbloquear}
            className="w-full !py-3"
          >
            Entrar con huella / Face ID
          </Button>
          <button
            type="button"
            onClick={cambiarCuenta}
            className="inline-flex items-center justify-center gap-1.5 text-xs text-muted-foreground transition hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" /> Cambiar de cuenta
          </button>
        </div>
      </div>
    );
  }

  if (mostrarAviso) {
    return (
      <div className="fixed bottom-24 left-4 right-4 z-40 mx-auto max-w-md lg:bottom-6 lg:left-auto lg:right-6">
        <div className="glass-card flex items-center gap-3 !p-3.5 shadow-xl">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-naranja-500/20 text-naranja-300">
            <Fingerprint className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Entra con huella en este dispositivo</div>
            <div className="text-xs text-muted-foreground">Desbloquea la app al instante con tu huella o Face ID.</div>
          </div>
          <Button type="button" variant="primary" loading={activando} onClick={activarDesdeAviso} className="!px-3 !py-1.5 !text-xs">
            Activar
          </Button>
          <button
            type="button"
            onClick={ocultarAviso}
            aria-label="Cerrar aviso de huella"
            className="rounded-xl p-1 text-muted-foreground transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
