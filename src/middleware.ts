import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { MODO_DEMO } from "@/lib/demo/modo";

export async function middleware(request: NextRequest) {
  // Modo demo local (solo `next dev` + NEXT_PUBLIC_DEMO=1): sin sesión; /login lleva directo al panel.
  if (MODO_DEMO) {
    if (request.nextUrl.pathname === "/login") return NextResponse.redirect(new URL("/panel", request.url));
    return NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/|logo.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
