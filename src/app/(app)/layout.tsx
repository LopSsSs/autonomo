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

  const { data: miembro } = await sb.from("miembros").select("rol, empresas(*)").eq("user_id", user.id).order("created_at").limit(1).maybeSingle();
  const empresa = (miembro as any)?.empresas;
  if (!miembro || !empresa) redirect("/onboarding");

  const { data: perfil } = await sb.from("perfil_fiscal").select("*").eq("empresa_id", empresa.id).maybeSingle();
  const inicial: Contexto = { userId: user.id, email: user.email ?? "", rol: (miembro as any).rol, empresa, perfil: (perfil as any) ?? null };

  return (
    <EmpresaProvider inicial={inicial}>
      <AppShell>{children}</AppShell>
    </EmpresaProvider>
  );
}
