// Función programada de Netlify: cada día a las 06:00 UTC
//  1) marca como vencidas las facturas enviadas fuera de plazo (/api/cron/vencidas) y
//  2) genera los borradores de facturas y los gastos recurrentes (/api/cron/recurrentes, migración 0019).
// Llama con CRON_SECRET (comparado en tiempo constante). Solo registra recuentos.
export default async () => {
  const secreto = process.env.CRON_SECRET;
  const base = process.env.URL; // la pone Netlify: URL principal del sitio
  if (!secreto || !base) {
    console.error("cron-vencidas: faltan CRON_SECRET o URL");
    return new Response("config", { status: 500 });
  }
  const llamar = async (ruta: string) => {
    const r = await fetch(`${base}/api/cron/${ruta}`, { method: "POST", headers: { authorization: `Bearer ${secreto}` } });
    const cuerpo = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    console.log(`cron ${ruta}: HTTP ${r.status} ${JSON.stringify(cuerpo)}`);
    return r.ok;
  };
  // Independientes: si una falla, la otra se ejecuta igual.
  const [a, b] = await Promise.all([llamar("vencidas"), llamar("recurrentes")]);
  return new Response(a && b ? "ok" : "error", { status: a && b ? 200 : 500 });
};

export const config = { schedule: "0 6 * * *" };
