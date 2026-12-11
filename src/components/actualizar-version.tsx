"use client";
import * as React from "react";
import { RefreshCw } from "lucide-react";

const MI_VERSION = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const CADA_MS = 60_000;

/**
 * Avisa cuando hay una versión nueva de la app: aparece un botón verde «Actualizar» arriba a la derecha.
 * Al pulsarlo se recarga la página con la versión nueva (el trabajo sin guardar no se toca hasta ese momento).
 */
export function ActualizarVersion() {
  const [nueva, setNueva] = React.useState(false);

  React.useEffect(() => {
    let vivo = true;
    const comprobar = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/version", { cache: "no-store", headers: { Accept: "application/json" } });
        if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return; // p. ej. redirigido al inicio de sesión
        const { id } = (await r.json()) as { id?: string };
        if (vivo && typeof id === "string" && id !== MI_VERSION) setNueva(true);
      } catch {
        /* sin conexión: se vuelve a probar en la próxima vuelta */
      }
    };
    void comprobar();
    const t = window.setInterval(() => void comprobar(), CADA_MS);
    document.addEventListener("visibilitychange", comprobar);
    return () => {
      vivo = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", comprobar);
    };
  }, []);

  if (!nueva) return null;
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] inline-flex animate-aparecer items-center gap-2 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-900/40 ring-1 ring-emerald-300/60 transition hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200"
      aria-label="Hay una versión nueva de la aplicación: actualizar"
    >
      <RefreshCw className="h-4 w-4" aria-hidden />
      Actualizar
    </button>
  );
}
