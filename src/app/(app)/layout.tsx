import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EmpresaProvider, type Contexto } from "@/components/providers/empresa-provider";
import { AppShell } from "@/components/shell/app-shell";

export const dynamic = "force-dynamic";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function PrivadoLayout({ children }: { children: React.ReactNode }) {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  // Empresa y perfil fiscal en una sola consulta (antes eran dos viajes seguidos a la base de datos en cada página).
  const { data: miembro } = await sb.from("miembros").select("rol, empresas(*, perfil_fiscal(*))").eq("user_id", user.id).order("created_at").limit(1).maybeSingle();
  if (!miembro || !(miembro as any).empresas) redirect("/onboarding");
  const { perfil_fiscal, ...empresa } = (miembro as any).empresas;
  const perfil = Array.isArray(perfil_fiscal) ? (perfil_fiscal[0] ?? null) : (perfil_fiscal ?? null);
  const inicial: Contexto = { userId: user.id, email: user.email ?? "", rol: (miembro as any).rol, empresa, perfil };

  return (
    <EmpresaProvider inicial={inicial}>
      <AppShell>{children}</AppShell>
    </EmpresaProvider>
  );
}
