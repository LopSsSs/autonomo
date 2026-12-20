"use client";
import * as React from "react";
import { RefreshCw } from "lucide-react";

const MI_VERSION = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const CADA_MS = 30_000;

/** Limpia la caché del navegador/PWA y el service worker antes de recargar la versión publicada. */
export async function forzarActualizacionApp(): Promise<void> {
  try {
    if ("caches" in window) {
      const claves = await window.caches.keys();
      await Promise.all(claves.map((k) => window.caches.delete(k)));
    }
  } catch {
    /* ignorar si el navegador restringe CacheStorage */
  }
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    /* ignorar si no hay service worker */
  }
  const url = new URL(window.location.href);
  url.searchParams.set("_v", String(Date.now()));
  window.location.replace(url.toString());
}

/**
 * Avisa cuando hay una versión nueva de la app: aparece un botón verde «Actualizar» arriba a la derecha.
 * Al pulsarlo limpia la caché PWA y recarga la página con la versión nueva.
 */
export function ActualizarVersion() {
  const [nueva, setNueva] = React.useState(false);
  const [actualizando, setActualizando] = React.useState(false);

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
      disabled={actualizando}
      onClick={() => {
        setActualizando(true);
        void forzarActualizacionApp();
      }}
      className="fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] inline-flex animate-aparecer items-center gap-2 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-900/40 ring-1 ring-emerald-300/60 transition hover:bg-emerald-400 disabled:opacity-75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200"
      aria-label="Hay una versión nueva de la aplicación: actualizar"
    >
      <RefreshCw className={`h-4 w-4 ${actualizando ? "animate-spin" : ""}`} aria-hidden />
      {actualizando ? "Actualizando…" : "Actualizar"}
    </button>
  );
}
