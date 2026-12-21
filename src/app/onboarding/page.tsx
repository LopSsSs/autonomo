"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, ErrorBox } from "@/components/glass";
import { createClient } from "@/lib/supabase/client";
import { hoyISO } from "@/lib/utils";

export default function OnboardingPage() {
  const router = useRouter();
  const sb = React.useMemo(() => createClient(), []);
  const [f, setF] = React.useState({
    razon_social: "", nif: "", regimen: "autonomo", direccion: "", cp: "", ciudad: "", provincia: "", email: "", iban: "",
    fecha_alta: hoyISO(), regimen_ss: "reta", cuota: "294", iae_codigo: "", iae_desc: "", iae_tipo: "profesional", retencion: "15",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [cargando, setCargando] = React.useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  React.useEffect(() => {
    let activo = true;
    sb.auth.getUser().then(async ({ data }) => {
      if (!activo) return;
      if (!data.user) {
        router.push("/login");
        return;
      }
      if (data.user.email) {
        setF((s) => (s.email ? s : { ...s, email: data.user.email ?? "" }));
      }
      // Si el usuario ya tiene empresa asociada, entra directamente a sus datos.
      const { data: miembro } = await sb.from("miembros").select("empresa_id").eq("user_id", data.user.id).limit(1).maybeSingle();
      if (activo && miembro?.empresa_id) {
        router.replace("/panel");
      }
    });
    return () => {
      activo = false;
    };
  }, [sb, router]);

  async function cerrarSesion() {
    await sb.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    const { data: id, error: e1 } = await sb.rpc("crear_empresa", {
      p_nif: f.nif, p_razon_social: f.razon_social, p_regimen: f.regimen, p_direccion: f.direccion || null, p_cp: f.cp || null,
      p_ciudad: f.ciudad || null, p_provincia: f.provincia || null, p_email: f.email || null, p_iban: f.iban || null,
    });
    if (e1 || !id) { setCargando(false); return setError(e1?.message ?? "No se pudo crear la empresa."); }
    const empresaId = id as string;
    const { error: e2 } = await sb.from("perfil_fiscal").insert({
      empresa_id: empresaId, nombre_fiscal: f.razon_social, nif: f.nif.toUpperCase(), domicilio_fiscal: [f.direccion, f.cp, f.ciudad].filter(Boolean).join(", ") || null,
      iban: f.iban || null, regimen_ss: f.regimen_ss, tarifa_plana: f.regimen_ss === "tarifa_plana", cuota_mensual_reta: Number(f.cuota) || 0,
      fecha_alta_actividad: f.fecha_alta || null, fecha_alta_censal: f.fecha_alta || null,
    });
    if (e2) { setCargando(false); return setError(e2.message); }
    if (f.iae_codigo.trim()) {
      const { error: e3 } = await sb.from("epigrafes_iae").insert({
        empresa_id: empresaId, codigo: f.iae_codigo.trim(), descripcion: f.iae_desc.trim() || f.iae_codigo.trim(), tipo: f.iae_tipo,
        retencion_pct: f.iae_tipo === "empresarial" ? 0 : Number(f.retencion), fecha_alta: f.fecha_alta || null,
      });
      if (e3) { setCargando(false); return setError(e3.message); }
    }
    router.push("/panel");
    router.refresh();
  }

  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="app-backdrop" aria-hidden />
      <div className="logo-marca logo-marca--fondo" aria-hidden />
      <form onSubmit={crear} className="glass-xl relative z-10 w-full max-w-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="logo-chico !h-14 !w-11" />
            <div>
              <h1 className="text-2xl font-semibold">Configura tu empresa</h1>
              <p className="text-sm text-muted-foreground">Tu espacio empieza completamente vacío. Estos datos aparecerán en tus facturas y podrás cambiarlos luego en Ajustes.</p>
            </div>
          </div>
          <button type="button" onClick={cerrarSesion} className="glass-btn !px-3 !py-1.5 !text-xs">
            Cambiar de cuenta
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre o razón social *"><Input required value={f.razon_social} onChange={set("razon_social")} /></Field>
          <Field label="NIF / CIF *"><Input required value={f.nif} onChange={set("nif")} placeholder="12345678Z" /></Field>
          <Field label="Tipo"><Select value={f.regimen} onChange={set("regimen")}><option value="autonomo">Autónomo</option><option value="sociedad">Sociedad</option></Select></Field>
          <Field label="Correo de contacto"><Input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="Dirección fiscal" className="sm:col-span-2"><Input value={f.direccion} onChange={set("direccion")} /></Field>
          <Field label="Código postal"><Input value={f.cp} onChange={set("cp")} /></Field>
          <Field label="Ciudad"><Input value={f.ciudad} onChange={set("ciudad")} /></Field>
          <Field label="IBAN de cobro" className="sm:col-span-2"><Input value={f.iban} onChange={set("iban")} placeholder="ES00 0000 0000 0000 0000 0000" /></Field>
        </div>
        <div className="glass-divider" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Alta en la actividad"><Input type="date" value={f.fecha_alta} onChange={set("fecha_alta")} /></Field>
          <Field label="Cotización"><Select value={f.regimen_ss} onChange={set("regimen_ss")}><option value="reta">RETA</option><option value="pluriactividad">Pluriactividad</option><option value="tarifa_plana">Tarifa plana</option></Select></Field>
          <Field label="Cuota mensual (€)"><Input type="number" step="0.01" min="0" value={f.cuota} onChange={set("cuota")} /></Field>
          <Field label="Epígrafe IAE (código)"><Input value={f.iae_codigo} onChange={set("iae_codigo")} placeholder="Ej. 774" /></Field>
          <Field label="Descripción"><Input value={f.iae_desc} onChange={set("iae_desc")} placeholder="Ej. Diseño y programación" /></Field>
          <Field label="Actividad"><Select value={f.iae_tipo} onChange={set("iae_tipo")}><option value="profesional">Profesional</option><option value="empresarial">Empresarial</option><option value="agricola">Agrícola</option><option value="ganadera">Ganadera</option></Select></Field>
          {f.iae_tipo !== "empresarial" && (
            <Field label="Retención en tus facturas" hint="15 % general · 7 % nuevos autónomos" className="sm:col-span-3">
              <Select value={f.retencion} onChange={set("retencion")}><option value="15">15 %</option><option value="7">7 %</option><option value="2">2 %</option><option value="1">1 %</option></Select>
            </Field>
          )}
        </div>
        <ErrorBox message={error} />
        <Button type="submit" variant="primary" loading={cargando} className="w-full">Crear mi empresa</Button>
      </form>
    </div>
  );
}
