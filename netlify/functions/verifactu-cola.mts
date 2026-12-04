// Función programada de Netlify: cada minuto procesa la cola de remisión VERI*FACTU (reintentos persistentes).
// Los pendientes viven en la base de datos (vf_registros), así que sobreviven a cualquier reinicio o despliegue.
import { createClient } from "@supabase/supabase-js";
import { procesarCola } from "../../src/lib/verifactu/procesar";

export default async () => {
  const token = process.env.VERIFACTU_WORKER_TOKEN;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) {
    console.error("verifactu-cola: faltan variables de entorno (VERIFACTU_WORKER_TOKEN / Supabase)");
    return new Response("config", { status: 500 });
  }
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const lotes = await procesarCola({ rpc: (fn, args) => sb.rpc(fn, args), token, presupuestoMs: 24_000, timeoutMs: 20_000, maxLotes: 10 });
  // Solo recuento: nunca se registran datos fiscales ni certificados.
  if (lotes.length) console.log(`verifactu-cola: ${lotes.length} lote(s)`, lotes.map((l) => `${l.resultado}:${l.registros}`).join(" "));
  return new Response("ok");
};

export const config = { schedule: "* * * * *" };
