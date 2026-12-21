"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, RefreshCw } from "lucide-react";
import { NAV } from "./nav";
import { forzarActualizacionApp } from "@/components/actualizar-version";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { Modal } from "@/components/glass";
import { cn } from "@/lib/utils";
import { purgarCache } from "@/lib/cache-vistas";
import { bloquearSesionBiometrica } from "@/lib/auth/biometria";
import { BloqueoBiometrico } from "@/components/auth/bloqueo-biometrico";

function activo(path: string, href: string) {
  return path === href || path.startsWith(href + "/");
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const sb = useSupabase();
  const { empresa, email, rol } = useEmpresa();
  const [mas, setMas] = React.useState(false);
  const [actualizando, setActualizando] = React.useState(false);

  function actualizarApp() {
    setActualizando(true);
    void forzarActualizacionApp();
  }

  async function salir() {
    purgarCache(); // nada de la empresa queda en memoria para el siguiente usuario de este navegador
    bloquearSesionBiometrica();
    await sb.auth.signOut();
    router.push("/login");
    router.refresh();
  }
  const principales = NAV.filter((n) => n.principal);

  return (
    <div className="min-h-dvh">
      <BloqueoBiometrico />
      <div className="app-backdrop" aria-hidden><div className="logo-marca logo-marca--app" /></div>
      {/* Barra lateral (escritorio) */}
      <aside className="glass-sidebar fixed bottom-4 left-4 top-4 z-30 hidden w-[17rem] flex-col overflow-hidden p-4 lg:flex">
        <Link href="/panel" className="mb-4 flex shrink-0 items-center gap-3 px-2 pt-1">
          <span className="logo-chico !h-11 !w-9 shrink-0" />
          <div className="leading-tight">
            <div className="font-display text-xl tracking-tight">Autónomo</div>
            <div className="text-[11px] text-muted-foreground">Tu gestión de autónomo</div>
          </div>
        </Link>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">
          {NAV.map((n) => {
            const a = activo(path, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  "flex shrink-0 items-center gap-3 rounded-2xl px-3.5 py-2 text-sm font-medium transition",
                  a ? "bg-white/15 text-white shadow-int" : "text-muted-foreground hover:bg-white/8 hover:text-white",
                )}
                style={a ? { boxShadow: "inset 0 1px 0 rgba(255,255,255,.3), 0 0 18px -4px rgba(249,115,22,.5)" } : undefined}
              >
                <n.icon className={cn("h-[18px] w-[18px] shrink-0", a && "text-naranja-300")} />
                <span className="truncate">{n.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="glass-divider my-2.5 shrink-0" />
        <div className="shrink-0 px-2 text-xs">
          <div className="truncate font-semibold">{empresa.razon_social}</div>
          <div className="truncate text-muted-foreground">{email}</div>
          {rol === "asesor" && <div className="mt-1 inline-block rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-300">Asesor · solo lectura</div>}
        </div>
        <button
          type="button"
          onClick={actualizarApp}
          disabled={actualizando}
          className="mt-2 flex shrink-0 items-center gap-2 rounded-2xl px-3.5 py-2 text-sm text-muted-foreground transition hover:bg-white/8 hover:text-white disabled:opacity-60"
        >
          <RefreshCw className={cn("h-4 w-4 shrink-0", actualizando && "animate-spin")} />
          {actualizando ? "Actualizando…" : "Actualizar app"}
        </button>
        <button onClick={salir} className="mt-1 flex shrink-0 items-center gap-2 rounded-2xl px-3.5 py-2 text-sm text-muted-foreground transition hover:bg-white/8 hover:text-white">
          <LogOut className="h-4 w-4 shrink-0" /> Cerrar sesión
        </button>
      </aside>

      {/* Cabecera móvil */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 px-4 py-3 lg:hidden">
        <Link href="/panel" className="flex items-center gap-2">
          <span className="logo-chico" />
          <span className="font-display text-lg">Autónomo</span>
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          <span className="max-w-[11rem] truncate text-xs text-muted-foreground">{empresa.razon_social}</span>
          <button
            type="button"
            onClick={actualizarApp}
            disabled={actualizando}
            title="Actualizar aplicación"
            aria-label="Actualizar aplicación"
            className="glass-btn !px-2.5 !py-1.5 !text-xs shrink-0"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", actualizando && "animate-spin")} />
            <span className="hidden xs:inline">Actualizar</span>
          </button>
        </div>
      </header>

      <main className="relative min-w-0 overflow-x-clip px-4 pb-32 pt-2 lg:ml-[18.5rem] lg:px-8 lg:pb-10 lg:pt-8">
        <div className="mx-auto min-w-0 max-w-6xl animate-aparecer">{children}</div>
      </main>

      {/* Barra inferior flotante (móvil) */}
      <nav className="glass-nav lg:hidden" aria-label="Navegación principal">
        {principales.map((n) => (
          <Link key={n.href} href={n.href} className="glass-nav-item" data-active={activo(path, n.href)}>
            <span className="icono"><n.icon className="h-5 w-5 shrink-0" /></span>
            <span>{n.label}</span>
          </Link>
        ))}
        <button type="button" className="glass-nav-item" onClick={() => setMas(true)} data-active={!principales.some((n) => activo(path, n.href))}>
          <span className="icono"><Menu className="h-5 w-5 shrink-0" /></span>
          <span>Más</span>
        </button>
      </nav>
      <Modal open={mas} onClose={() => setMas(false)} title="Menú" size="sm">
        <div className="grid grid-cols-2 gap-2">
          {NAV.filter((n) => !n.principal).map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMas(false)} className="glass-btn !justify-start">
              <n.icon className="h-4 w-4" /> {n.label}
            </Link>
          ))}
          <button type="button" onClick={actualizarApp} disabled={actualizando} className="glass-btn !justify-start">
            <RefreshCw className={cn("h-4 w-4", actualizando && "animate-spin")} />
            {actualizando ? "Actualizando…" : "Actualizar app"}
          </button>
          <button onClick={salir} className="glass-btn !justify-start"><LogOut className="h-4 w-4" /> Salir</button>
        </div>
      </Modal>
    </div>
  );
}
