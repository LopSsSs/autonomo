"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Field, Input, ErrorBox } from "@/components/glass";
import { BotonGoogle } from "@/components/auth/boton-google";
import { guardarCredencialNavegador, marcarSesionDesbloqueada } from "@/lib/auth/biometria";
import { createClient } from "@/lib/supabase/client";

export default function RegistroPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [cargando, setCargando] = React.useState(false);

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("La contraseña debe tener al menos 8 caracteres.");
    setCargando(true);
    const { data, error } = await createClient().auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${location.origin}/auth/callback?volver=/onboarding` },
    });
    setCargando(false);
    if (error) return setError(error.message);
    if (data.session) {
      if (data.user?.id) marcarSesionDesbloqueada(data.user.id);
      await guardarCredencialNavegador(email.trim(), password);
      router.push("/onboarding");
      router.refresh();
    } else {
      setAviso("Te hemos enviado un correo para confirmar la cuenta. Ábrelo y entrarás directamente a configurar tu espacio vacío.");
    }
  }
  return (
    <div className="glass-xl w-full max-w-md">
      <div className="mb-6 text-center">
        <span className="logo-chico mx-auto !h-16 !w-12" />
        <h1 className="mt-3 text-2xl font-semibold">Crear cuenta</h1>
        <p className="mt-1 text-sm text-muted-foreground">Cada correo tiene su propia app independiente y vacía de datos.</p>
      </div>
      {aviso ? (
        <div className="space-y-4 text-center">
          <p className="rounded-2xl border border-green-400/30 bg-green-500/10 px-4 py-3 text-sm text-green-200">{aviso}</p>
          <Link href="/login" className="glass-btn w-full">Ir a iniciar sesión</Link>
        </div>
      ) : (
        <div className="space-y-4">
          <BotonGoogle
            texto="Crear cuenta rápida con Google"
            volver="/panel"
            onError={(m) => setError(m || null)}
            disabled={cargando}
          />
          <div className="relative flex items-center py-1">
            <div className="flex-1 border-t border-white/15" />
            <span className="px-3 text-xs text-muted-foreground">o con tu correo</span>
            <div className="flex-1 border-t border-white/15" />
          </div>
          <form onSubmit={registrar} className="space-y-4">
            <Field label="Correo electrónico">
              <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@correo.com" />
            </Field>
            <Field label="Contraseña" hint="Mínimo 8 caracteres.">
              <Input type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>
            <ErrorBox message={error} />
            <Button type="submit" variant="primary" loading={cargando} className="w-full">Crear cuenta</Button>
            <p className="text-center text-sm text-muted-foreground">
              ¿Ya tienes cuenta? <Link href="/login" className="texto-acento font-semibold">Entrar</Link>
            </p>
          </form>
        </div>
      )}
    </div>
  );
}
