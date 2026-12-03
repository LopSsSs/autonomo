import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";

/** Cliente de Supabase para Server Components, Route Handlers y Server Actions. */
export async function createClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return store.getAll();
      },
      setAll(lista: { name: string; value: string; options: CookieOptions }[]) {
        try {
          lista.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* Server Component: la sesión se refresca en el middleware */
        }
      },
    },
  });
}

