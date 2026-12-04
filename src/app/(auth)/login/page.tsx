"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button, Field, Input, ErrorBox } from "@/components/glass";
import { createClient } from "@/lib/supabase/client";

function Formulario() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [cargando, setCargando] = React.useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(error.message === "Invalid login credentials" ? "Email o contraseña incorrectos." : error.message);
      setCargando(false);
      return;
    }
    // Solo rutas internas: evita redirecciones abiertas (//evil.com, https://…, \\).
    const volver = params.get("volver") ?? "";
    const seguro = volver.startsWith("/") && !volver.startsWith("//") && !volver.includes("\\");
    router.push(seguro ? volver : "/panel");
    router.refresh();
  }
  return (
    <form onSubmit={entrar} className="space-y-4">
      <Field label="Correo electrónico">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@correo.com" />
      </Field>
      <Field label="Contraseña">
        <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
      </Field>
      <ErrorBox message={error} />
      <Button type="submit" variant="primary" loading={cargando} className="w-full">Entrar</Button>
      <p className="text-center text-sm text-muted-foreground">
        ¿Aún no tienes cuenta? <Link href="/registro" className="texto-acento font-semibold">Crear cuenta</Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="glass-xl w-full max-w-md">
      <div className="mb-6 text-center">
        <span className="logo-chico mx-auto !h-20 !w-16 animate-flotar" />
        <h1 className="mt-3 font-display text-4xl tracking-tight">Autónomo</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tu negocio, en orden. Facturas, gastos e impuestos en un solo sitio.</p>
      </div>
      <Suspense fallback={null}>
        <Formulario />
      </Suspense>
    </div>
  );
}
