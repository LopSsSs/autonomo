import { createBrowserClient } from "@supabase/ssr";
import { invalidarVistas } from "@/lib/cache-vistas";
import { MODO_DEMO } from "@/lib/demo/modo";
import { crearClienteDemo } from "@/lib/demo/cliente-demo";

let cliente: ReturnType<typeof createBrowserClient> | null = null;

/** RPC que solo leen: no caducan la caché de vistas (el resto de RPC escriben). */
const RPC_LECTURA = new Set([
  "modelo_303", "presupuesto_publico", "regla_70", "retencion_sugerida", "sugerir_conciliacion",
  "vf_certificado_info", "vf_verificar_cadena", "resumen_panel", "camp_ya_enviados",
]);

/** ¿Esta petición a PostgREST modifica datos? (tablas: POST/PATCH/PUT/DELETE; RPC: todas salvo las de lectura) */
export function esMutacion(metodo: string, url: string): boolean {
  const m = metodo.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return false;
  let ruta: string;
  try {
    ruta = new URL(url).pathname;
  } catch {
    return false;
  }
  if (!ruta.startsWith("/rest/v1/")) return false;
  const rpc = /^\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(ruta);
  return rpc ? !RPC_LECTURA.has(rpc[1] ?? "") : true;
}

/** Cliente de Supabase para componentes de cliente (singleton). Cada escritura caduca la caché de vistas. */
export function createClient() {
  if (MODO_DEMO) {
    // Solo `npm run dev:demo`: datos de ejemplo en memoria, sin Supabase (en producción MODO_DEMO es false en compilación).
    cliente ??= crearClienteDemo() as unknown as ReturnType<typeof createBrowserClient>;
    return cliente;
  }
  if (!cliente) {
    cliente = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: {
        fetch: async (entrada: RequestInfo | URL, init?: RequestInit) => {
          const r = await fetch(entrada, init);
          const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
          const metodo = init?.method ?? (entrada instanceof Request ? entrada.method : "GET");
          if (r.ok && esMutacion(metodo, url)) invalidarVistas();
          return r;
        },
      },
    });
  }
  return cliente;
}
