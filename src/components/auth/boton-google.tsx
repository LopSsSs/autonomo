"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";

function IconoGoogle() {
  return (
    <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * Botón de acceso rápido con Google (OAuth PKCE vía `/auth/callback`).
 * Si el correo es nuevo, el usuario entra con una empresa completamente vacía en `/onboarding`.
 */
export function BotonGoogle({
  texto = "Continuar con Google",
  volver,
  loginHint,
  onError,
  disabled,
}: {
  texto?: string;
  volver?: string;
  loginHint?: string;
  onError?: (msg: string) => void;
  disabled?: boolean;
}) {
  const [cargando, setCargando] = React.useState(false);

  async function entrarConGoogle() {
    onError?.("");
    setCargando(true);
    const destino = new URL("/auth/callback", window.location.origin);
    if (volver && volver.startsWith("/") && !volver.startsWith("//") && !volver.includes("\\")) {
      destino.searchParams.set("volver", volver);
    }
    const queryParams: Record<string, string> = {
      prompt: loginHint ? "select_account" : "select_account",
    };
    if (loginHint) queryParams.login_hint = loginHint;

    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: destino.toString(),
        queryParams,
      },
    });
    if (error) {
      setCargando(false);
      onError?.(
        error.message.includes("provider is not enabled")
          ? "El acceso con Google aún no está activado en Supabase (Authentication → Providers → Google)."
          : error.message,
      );
    }
  }

  return (
    <button
      type="button"
      onClick={entrarConGoogle}
      disabled={disabled || cargando}
      className="glass-btn w-full justify-center gap-2.5 !py-2.5 font-medium"
    >
      <IconoGoogle />
      <span>{cargando ? "Conectando con Google…" : texto}</span>
    </button>
  );
}
