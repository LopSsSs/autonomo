"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Fingerprint } from "lucide-react";
import { Button, Field, Input, ErrorBox } from "@/components/glass";
import { BotonGoogle } from "@/components/auth/boton-google";
import { createClient } from "@/lib/supabase/client";
import {
  esCancelacionBiometria,
  guardarCredencialNavegador,
  leerConfigBiometria,
  marcarSesionDesbloqueada,
  soporteWebAuthn,
  verificarBiometria,
  type ConfigBiometria,
} from "@/lib/auth/biometria";

const ERRORES_OAUTH: Record<string, string> = {
  oauth_cancelado: "Has cancelado el inicio de sesión con Google.",
  oauth_error: "No se pudo completar el acceso con Google. Inténtalo de nuevo.",
};

interface PasswordCredentialNavegador extends Credential {
  id: string;
  password?: string;
}

function Formulario() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [cargando, setCargando] = React.useState(false);
  const [cargandoHuella, setCargandoHuella] = React.useState(false);
  const [bioConfig, setBioConfig] = React.useState<ConfigBiometria | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = React.useState(true);
  const [comprobadoBio, setComprobadoBio] = React.useState(false);
  const autoLanzadoRef = React.useRef(false);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  const volver = params.get("volver") ?? "";
  const seguro = volver.startsWith("/") && !volver.startsWith("//") && !volver.includes("\\");
  const destino = seguro ? volver : "/panel";

  React.useEffect(() => {
    const errParam = params.get("error");
    if (errParam && ERRORES_OAUTH[errParam]) {
      setError(ERRORES_OAUTH[errParam]);
      setMostrarFormulario(true);
    }
  }, [params]);

  const intentarAccesoConHuella = React.useCallback(async (cfg: ConfigBiometria, automatico: boolean) => {
    setError(null);
    setAviso(null);
    setCargandoHuella(true);
    try {
      const verificada = await verificarBiometria(cfg);
      if (verificada.provider === "google") {
        const callbackUrl = new URL("/auth/callback", window.location.origin);
        if (seguro) callbackUrl.searchParams.set("volver", volver);
        const { error: errGoogle } = await createClient().auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: callbackUrl.toString(),
            queryParams: { login_hint: verificada.email },
          },
        });
        if (errGoogle) {
          setError(errGoogle.message);
          setCargandoHuella(false);
        }
        return;
      }

      // Cuenta con correo y contraseña: intenta recuperar la contraseña del gestor seguro del móvil.
      if ("PasswordCredential" in window && navigator.credentials?.get) {
        try {
          const cred = (await navigator.credentials.get({
            password: true,
            mediation: automatico ? "silent" : "optional",
          } as CredentialRequestOptions)) as PasswordCredentialNavegador | null;
          if (cred?.id && cred.password) {
            const { data: resSign, error: errSign } = await createClient().auth.signInWithPassword({
              email: cred.id,
              password: cred.password,
            });
            if (!errSign) {
              if (resSign.user?.id) marcarSesionDesbloqueada(resSign.user.id);
              router.push(destino);
              router.refresh();
              return;
            }
          }
        } catch {
          /* el navegador no devolvió credencial guardada; caemos al formulario pre-rellenado */
        }
      }

      setEmail(verificada.email);
      setMostrarFormulario(true);
      setAviso("Huella verificada. Introduce tu contraseña esta vez para guardarla en el gestor seguro de tu móvil (las próximas veces entrarás solo con la huella), o usa Google.");
      setCargandoHuella(false);
      window.setTimeout(() => passwordRef.current?.focus(), 50);
    } catch (err) {
      if (automatico && esCancelacionBiometria(err)) {
        // Si el navegador exige gesto del usuario o canceló el diálogo, se mantiene la vista de huella sin error rojo.
        setCargandoHuella(false);
        return;
      }
      setError(err instanceof Error ? err.message : "No se pudo verificar la huella.");
      setCargandoHuella(false);
    }
  }, [destino, router, seguro, volver]);

  React.useEffect(() => {
    const guardada = leerConfigBiometria();
    const hayErrorOauth = Boolean(params.get("error"));
    if (guardada && soporteWebAuthn()) {
      setBioConfig(guardada);
      setMostrarFormulario(hayErrorOauth);
      setComprobadoBio(true);
      if (!autoLanzadoRef.current && !hayErrorOauth) {
        autoLanzadoRef.current = true;
        void intentarAccesoConHuella(guardada, true);
      }
      return;
    }
    setComprobadoBio(true);
  }, [intentarAccesoConHuella, params]);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAviso(null);
    setCargando(true);
    const correo = email.trim();
    const { data, error } = await createClient().auth.signInWithPassword({ email: correo, password });
    if (error) {
      setError(error.message === "Invalid login credentials" ? "Email o contraseña incorrectos." : error.message);
      setCargando(false);
      return;
    }
    if (data.user?.id) marcarSesionDesbloqueada(data.user.id);
    await guardarCredencialNavegador(correo, password);
    router.push(destino);
    router.refresh();
  }

  function entrarConHuella() {
    if (!bioConfig || cargandoHuella) return;
    void intentarAccesoConHuella(bioConfig, false);
  }

  if (!comprobadoBio) {
    return null;
  }

  // Cuando hay huella configurada en este móvil, mostramos primero la pantalla limpia de desbloqueo biométrico
  // (sin enseñar el formulario de correo salvo que el usuario pulse «Usar correo u otra cuenta»).
  if (bioConfig && !mostrarFormulario) {
    return (
      <div className="space-y-5 text-center">
        <button
          type="button"
          onClick={entrarConHuella}
          disabled={cargandoHuella}
          aria-label="Coloca tu huella para entrar"
          className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-naranja-400/40 bg-naranja-500/15 text-naranja-300 transition hover:scale-105 hover:bg-naranja-500/25 active:scale-95 disabled:opacity-80"
        >
          <Fingerprint className={cargandoHuella ? "h-10 w-10 animate-pulse" : "h-10 w-10"} />
        </button>
        <div>
          <p className="text-sm font-medium">{bioConfig.email}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {cargandoHuella ? "Coloca tu huella en el sensor del móvil…" : "Toca el icono o el botón para desbloquear con tu huella."}
          </p>
        </div>
        <ErrorBox message={error} />
        <Button
          type="button"
          variant="primary"
          loading={cargandoHuella}
          icon={<Fingerprint className="h-5 w-5" />}
          onClick={entrarConHuella}
          className="w-full !py-3"
        >
          Entrar con huella / Face ID
        </Button>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setAviso(null);
            setMostrarFormulario(true);
          }}
          className="text-xs text-muted-foreground transition hover:text-white"
        >
          Usar correo u otra cuenta
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {bioConfig && (
        <Button
          type="button"
          variant="primary"
          loading={cargandoHuella}
          icon={<Fingerprint className="h-5 w-5" />}
          onClick={entrarConHuella}
          className="w-full !py-3"
        >
          Entrar con huella · {bioConfig.email}
        </Button>
      )}

      <BotonGoogle
        texto="Continuar con Google"
        volver={seguro ? volver : undefined}
        onError={(m) => setError(m || null)}
        disabled={cargando || cargandoHuella}
      />

      <div className="relative flex items-center py-1">
        <div className="flex-1 border-t border-white/15" />
        <span className="px-3 text-xs text-muted-foreground">o con tu correo</span>
        <div className="flex-1 border-t border-white/15" />
      </div>

      <form onSubmit={entrar} className="space-y-4">
        <Field label="Correo electrónico">
          <Input
            type="email"
            autoComplete="username webauthn"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
          />
        </Field>
        <Field label="Contraseña">
          <Input
            ref={passwordRef}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </Field>
        {aviso && (
          <p className="rounded-2xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-200">{aviso}</p>
        )}
        <ErrorBox message={error} />
        <Button type="submit" variant={bioConfig ? "glass" : "primary"} loading={cargando} className="w-full">
          Entrar con correo
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          ¿Aún no tienes cuenta?{" "}
          <Link href="/registro" className="texto-acento font-semibold">
            Crear cuenta
          </Link>
        </p>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="glass-xl w-full max-w-md">
      <div className="mb-6 text-center">
        <span className="logo-chico mx-auto !h-20 !w-16 animate-flotar" />
        <h1 className="mt-3 font-display text-4xl tracking-tight">Autónomo</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tu negocio, en orden. Facturas, gastos e impuestos en un solo sitio.</p>
      </div>
      <Suspense fallback={null}>
        <Formulario />
      </Suspense>
    </div>
  );
}
