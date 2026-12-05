import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { esRol } from "@/lib/roles";
import { EmpresaProvider, type Contexto, type Empresa, type PerfilFiscal } from "@/components/providers/empresa-provider";
import { AppShell } from "@/components/shell/app-shell";
import { MODO_DEMO } from "@/lib/demo/modo";
import { crearDatosDemo, EMAIL_DEMO, USUARIO_ID } from "@/lib/demo/datos";

export const dynamic = "force-dynamic";

export default async function PrivadoLayout({ children }: { children: React.ReactNode }) {
  if (MODO_DEMO) {
    // Solo `npm run dev:demo`: empresa de ejemplo, sin tocar Supabase.
    const d = crearDatosDemo();
    const inicial: Contexto = { userId: USUARIO_ID, email: EMAIL_DEMO, rol: "owner", empresa: d.empresas![0] as unknown as Empresa, perfil: (d.perfil_fiscal![0] ?? null) as unknown as PerfilFiscal };
    return (
      <EmpresaProvider inicial={inicial}>
        <div className="pointer-events-none fixed left-1/2 top-2 z-[80] -translate-x-1/2 rounded-full bg-amber-500/90 px-3 py-1 text-xs font-semibold text-black shadow">
          MODO DEMO · datos de ejemplo, no se guarda nada
        </div>
        <AppShell>{children}</AppShell>
      </EmpresaProvider>
    );
  }
  const sb = await createClient();
  // Firma del JWT verificada en local (ES256 + JWKS en caché): sin segundo viaje a Auth tras el middleware.
  // La consulta de miembros va con el mismo token y PostgREST/RLS lo vuelve a validar en el servidor.
  const { data: auth } = await sb.auth.getClaims();
  const claims = auth?.claims;
  if (!claims?.sub) redirect("/login");
  const user = { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };

  // Empresa y perfil fiscal en una sola consulta (antes eran dos viajes seguidos a la base de datos en cada página).
  const { data: miembro } = await sb.from("miembros").select("rol, empresas(*, perfil_fiscal(*))").eq("user_id", user.id).order("created_at").limit(1).maybeSingle();
  type FilaMiembro = { rol: unknown; empresas: (Empresa & { perfil_fiscal: PerfilFiscal | PerfilFiscal[] | null }) | null };
  const fila = miembro as unknown as FilaMiembro | null;
  if (!fila?.empresas) redirect("/onboarding");
  const { perfil_fiscal, ...empresa } = fila.empresas;
  const perfil: PerfilFiscal = Array.isArray(perfil_fiscal) ? (perfil_fiscal[0] ?? null) : (perfil_fiscal ?? null);
  // Un rol desconocido se trata como asesor (solo lectura): mejor quedarse corto que dar escritura de más.
  const inicial: Contexto = { userId: user.id, email: user.email ?? "", rol: esRol(fila.rol) ? fila.rol : "asesor", empresa, perfil };

  return (
    <EmpresaProvider inicial={inicial}>
      <AppShell>{children}</AppShell>
    </EmpresaProvider>
  );
}
