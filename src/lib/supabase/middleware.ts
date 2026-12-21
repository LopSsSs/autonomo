import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /api/cron/ se autentica con CRON_SECRET (secretoCronValido), no con la sesión: sin esto el cron acababa en /login.
// /auth/ permite completar el callback de Google OAuth y los enlaces de confirmación de correo.
const PUBLICAS = ["/login", "/registro", "/auth/", "/privacidad", "/condiciones", "/p/", "/api/public", "/api/cron/", "/offline"];

/** Refresca la sesión y protege las rutas privadas. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(lista: { name: string; value: string; options: CookieOptions }[]) {
        lista.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        lista.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // getClaims verifica la firma del JWT (ES256) en local con las claves públicas del proyecto (JWKS en caché)
  // y rechaza tokens caducados: ya no hay un viaje al servidor de Auth en cada navegación. La sesión se sigue
  // renovando aquí mismo (getSession interno) y las cookies nuevas viajan en la respuesta.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;
  const path = request.nextUrl.pathname;
  const esPublica = PUBLICAS.some((p) => path === p.replace(/\/$/, "") || path.startsWith(p));
  if (!user && !esPublica) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("volver", path);
    return NextResponse.redirect(url);
  }
  if (user && (path.startsWith("/login") || path.startsWith("/registro"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/panel";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

