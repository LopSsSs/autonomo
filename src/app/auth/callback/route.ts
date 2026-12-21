import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Valida que la ruta de retorno sea interna y segura (sin redirecciones abiertas). */
function rutaSegura(valor: string | null): string {
  if (!valor) return "/panel";
  if (valor.startsWith("/") && !valor.startsWith("//") && !valor.includes("\\")) {
    return valor;
  }
  return "/panel";
}

/**
 * Callback de autenticación (Google OAuth y enlaces de confirmación de correo).
 * Intercambia el código PKCE por una sesión real en cookies y redirige al destino.
 * Si el usuario es nuevo y no tiene empresa en `miembros`, `(app)/layout.tsx` lo lleva
 * automáticamente a `/onboarding` con la aplicación completamente vacía.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const errorDesc = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  const volver = rutaSegura(url.searchParams.get("volver"));

  if (errorDesc) {
    const loginUrl = new URL("/login", url.origin);
    loginUrl.searchParams.set("error", "oauth_cancelado");
    return NextResponse.redirect(loginUrl);
  }

  if (code) {
    const sb = await createClient();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(volver, url.origin));
    }
  }

  const loginUrl = new URL("/login", url.origin);
  loginUrl.searchParams.set("error", "oauth_error");
  return NextResponse.redirect(loginUrl);
}
