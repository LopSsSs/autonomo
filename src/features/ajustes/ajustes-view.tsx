"use client";
import * as React from "react";
import { Plus, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Select, Tabs } from "@/components/glass";
import { eur, fechaES } from "@/lib/utils";
import { filasDesdeJson, parseJsonRaw, verificarCadena, type ResultadoCadena } from "./cadena";
import { SeguridadTab } from "./seguridad-ajustes";
import dynamic from "next/dynamic";
// La pestaña VERI*FACTU (la más pesada) solo se descarga al abrirla.
const AjustesVerifactu = dynamic(() => import("./verifactu-ajustes").then((m) => m.AjustesVerifactu), { ssr: false });

/** Fila de Supabase vista por los formularios: textos y números (los booleanos se leen con !!). */
type Campo = string | number | boolean | null | undefined;
/** Valor de un campo para un <Input>/<Select>: vacío si no hay dato. */
const v = (x: Campo): string | number => (x == null || typeof x === "boolean" ? "" : x);
const t = (x: Campo): string => (x == null ? "" : String(x));
type Fila = Record<string, Campo>;
type Tab = "empresa" | "perfil" | "epigrafes" | "catalogo" | "series" | "cuotas" | "verifactu" | "seguridad" | "auditoria";
const num = (v: unknown) => (v === "" || v == null ? null : Number(v));

function Guardar({ cargando, error }: { cargando: boolean; error: string | null }) {
  return (<><ErrorBox message={error} /><div className="flex justify-end"><Button type="submit" variant="primary" loading={cargando}>Guardar cambios</Button></div></>);
}

export function AjustesView() {
  const [tab, setTab] = React.useState<Tab>("empresa");
  return (
    <>
      <PageHeader title="Ajustes" subtitle="Datos de tu empresa, perfil fiscal, epígrafes, catálogo, series y auditoría." />
      <div className="mb-5 overflow-x-auto pb-1">
        <Tabs value={tab} onChange={setTab} items={[
          { id: "empresa", label: "Empresa" }, { id: "perfil", label: "Perfil fiscal" }, { id: "epigrafes", label: "Epígrafes IAE" },
          { id: "catalogo", label: "Catálogo" }, { id: "series", label: "Series" }, { id: "cuotas", label: "Cuotas de autónomo" }, { id: "verifactu", label: "VERI*FACTU" }, { id: "seguridad", label: "Seguridad y huella" }, { id: "auditoria", label: "Auditoría" },
        ]} />
      </div>
      {tab === "verifactu" && <AjustesVerifactu />}
      {tab === "seguridad" && <SeguridadTab />}
      {tab === "empresa" && <EmpresaTab />}
      {tab === "perfil" && <PerfilTab />}
      {tab === "epigrafes" && <EpigrafesTab />}
      {tab === "catalogo" && <CatalogoTab />}
      {tab === "series" && <SeriesTab />}
      {tab === "cuotas" && <CuotasTab />}
      {tab === "auditoria" && <AuditoriaTab />}
    </>
  );
}

function useForm(inicial: Fila) {
  const [f, setF] = React.useState<Fila>(inicial);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.type === "checkbox" && e.target instanceof HTMLInputElement ? e.target.checked : e.target.value }));
  return { f, setF, set };
}

/* ------------------------------------------------------------------ Empresa */
function EmpresaTab() {
  const { empresa, recargar } = useEmpresa();
  const sb = useSupabase(); const toast = useToast();
  const { f, set } = useForm(empresa);
  const [cargando, setCargando] = React.useState(false); const [error, setError] = React.useState<string | null>(null);
  const [logo, setLogo] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!empresa.logo_path) return;
    sb.storage.from("logos").createSignedUrl(empresa.logo_path, 3600).then(({ data }) => setLogo(data?.signedUrl ?? null));
  }, [sb, empresa.logo_path]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setCargando(true); setError(null);
    const { error } = await sb.from("empresas").update({
      razon_social: f.razon_social, nif: String(f.nif).toUpperCase(), nombre_comercial: f.nombre_comercial || null, direccion: f.direccion || null, cp: f.cp || null,
      ciudad: f.ciudad || null, provincia: f.provincia || null, email: f.email || null, telefono: f.telefono || null, iban: f.iban || null,
      regimen: f.regimen, recargo_equivalencia: !!f.recargo_equivalencia, irpf_defecto: Number(f.irpf_defecto) || 0,
    }).eq("id", empresa.id);
    setCargando(false);
    if (error) return setError(error.message);
    toast.ok("Datos de la empresa guardados"); recargar();
  }
  async function subirLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast.error("El logo no puede superar 2 MB.");
    const ruta = `${empresa.id}/logo.png`;
    const { error } = await sb.storage.from("logos").upload(ruta, file, { upsert: true, contentType: file.type });
    if (error) return toast.error(error.message);
    await sb.from("empresas").update({ logo_path: ruta }).eq("id", empresa.id);
    toast.ok("Logo actualizado"); recargar();
  }
  return (
    <form onSubmit={guardar} className="space-y-4">
      <Card className="grid gap-3 sm:grid-cols-2">
        <Field label="Razón social"><Input required value={v(f.razon_social)} onChange={set("razon_social")} /></Field>
        <Field label="NIF / CIF"><Input required value={v(f.nif)} onChange={set("nif")} /></Field>
        <Field label="Nombre comercial"><Input value={v(f.nombre_comercial)} onChange={set("nombre_comercial")} /></Field>
        <Field label="Tipo"><Select value={v(f.regimen)} onChange={set("regimen")}><option value="autonomo">Autónomo</option><option value="sociedad">Sociedad</option></Select></Field>
        <Field label="Dirección" className="sm:col-span-2"><Input value={v(f.direccion)} onChange={set("direccion")} /></Field>
        <Field label="C. postal"><Input value={v(f.cp)} onChange={set("cp")} /></Field>
        <Field label="Ciudad"><Input value={v(f.ciudad)} onChange={set("ciudad")} /></Field>
        <Field label="Provincia"><Input value={v(f.provincia)} onChange={set("provincia")} /></Field>
        <Field label="Teléfono"><Input value={v(f.telefono)} onChange={set("telefono")} /></Field>
        <Field label="Correo"><Input type="email" value={v(f.email)} onChange={set("email")} /></Field>
        <Field label="IBAN de cobro"><Input value={v(f.iban)} onChange={set("iban")} /></Field>
        <Field label="Retención por defecto en tus facturas"><Select value={String(f.irpf_defecto)} onChange={set("irpf_defecto")}>{[0, 1, 2, 7, 15].map((n) => <option key={n} value={n}>{n} %</option>)}</Select></Field>
        <label className="flex items-center gap-2 px-1 text-sm sm:col-span-2"><input type="checkbox" checked={!!f.recargo_equivalencia} onChange={set("recargo_equivalencia")} /> Mi actividad está en recargo de equivalencia</label>
      </Card>
      <Card className="flex flex-wrap items-center gap-4">
        <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl border border-white/15 bg-white/5">{logo ? <img src={logo} alt="Logo de la empresa" className="h-full w-full object-contain" /> : <span className="logo-chico" />}</div>
        <div className="flex-1"><div className="font-semibold">Logo para tus facturas</div><div className="text-sm text-muted-foreground">PNG o JPG, máximo 2 MB.</div></div>
        <label className="glass-btn cursor-pointer"><Upload className="h-4 w-4" />Subir logo<input type="file" accept="image/png,image/jpeg" className="hidden" onChange={subirLogo} /></label>
      </Card>
      <Guardar cargando={cargando} error={error} />
    </form>
  );
}

/* ------------------------------------------------------------------ Perfil fiscal */
function PerfilTab() {
  const { empresa, perfil, recargar } = useEmpresa();
  const sb = useSupabase(); const toast = useToast();
  const { f, set } = useForm({ regimen_ss: "reta", tarifa_plana: false, base_cotizacion: "", cuota_mensual_reta: 0, fecha_alta_censal: "", fecha_alta_actividad: "", estimacion_irpf: "directa_simplificada", regimen_iva: "general", gastos_dificil_justificacion: true, ...(perfil ?? {}) });
  const [cargando, setCargando] = React.useState(false); const [error, setError] = React.useState<string | null>(null);
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setCargando(true); setError(null);
    const { error } = await sb.from("perfil_fiscal").upsert({
      empresa_id: empresa.id, nombre_fiscal: f.nombre_fiscal || empresa.razon_social, nif: f.nif || empresa.nif, domicilio_fiscal: f.domicilio_fiscal || null, iban: f.iban || empresa.iban,
      regimen_ss: f.regimen_ss, tarifa_plana: !!f.tarifa_plana, base_cotizacion: num(f.base_cotizacion), cuota_mensual_reta: Number(f.cuota_mensual_reta) || 0,
      fecha_alta_censal: f.fecha_alta_censal || null, fecha_alta_actividad: f.fecha_alta_actividad || null, estimacion_irpf: f.estimacion_irpf, regimen_iva: f.regimen_iva,
      gastos_dificil_justificacion: !!f.gastos_dificil_justificacion,
    });
    setCargando(false);
    if (error) return setError(error.message);
    toast.ok("Perfil fiscal guardado"); recargar();
  }
  return (
    <form onSubmit={guardar} className="space-y-4">
      <Card className="grid gap-3 sm:grid-cols-2">
        <p className="text-sm text-muted-foreground sm:col-span-2">Estos datos (modelos 036/037) alimentan los cálculos de retenciones, el modelo 130 y la regla del 70 %.</p>
        <Field label="Domicilio fiscal" className="sm:col-span-2"><Input value={v(f.domicilio_fiscal)} onChange={set("domicilio_fiscal")} /></Field>
        <Field label="Alta censal (036/037)"><Input type="date" value={v(f.fecha_alta_censal)} onChange={set("fecha_alta_censal")} /></Field>
        <Field label="Alta en la actividad" hint="El 7 % de retención aplica el año del alta y los dos siguientes."><Input type="date" value={v(f.fecha_alta_actividad)} onChange={set("fecha_alta_actividad")} /></Field>
        <Field label="Cotización a la Seguridad Social"><Select value={v(f.regimen_ss)} onChange={set("regimen_ss")}><option value="reta">RETA</option><option value="pluriactividad">Pluriactividad</option><option value="tarifa_plana">Tarifa plana</option></Select></Field>
        <Field label="Cuota mensual (€)" hint="Se deduce en el IRPF (modelo 130)."><Input type="number" step="0.01" min="0" value={v(f.cuota_mensual_reta)} onChange={set("cuota_mensual_reta")} /></Field>
        <Field label="Base de cotización (€)"><Input type="number" step="0.01" min="0" value={v(f.base_cotizacion)} onChange={set("base_cotizacion")} /></Field>
        <Field label="Estimación de IRPF"><Select value={v(f.estimacion_irpf)} onChange={set("estimacion_irpf")}><option value="directa_simplificada">Directa simplificada</option><option value="directa_normal">Directa normal</option></Select></Field>
        <Field label="Régimen de IVA"><Select value={v(f.regimen_iva)} onChange={set("regimen_iva")}><option value="general">General</option><option value="recargo_equivalencia">Recargo de equivalencia</option><option value="simplificado">Simplificado</option><option value="exento">Exento</option></Select></Field>
        <label className="flex items-center gap-2 px-1 text-sm"><input type="checkbox" checked={!!f.gastos_dificil_justificacion} onChange={set("gastos_dificil_justificacion")} /> Aplicar 5 % de gastos de difícil justificación (máx. 2.000 €)</label>
      </Card>
      <Guardar cargando={cargando} error={error} />
    </form>
  );
}

/* ------------------------------------------------------------------ CRUD genérico (epígrafes y catálogo) */
function EpigrafesTab() {
  const { empresa } = useEmpresa(); const sb = useSupabase(); const toast = useToast();
  const [lista, setLista] = React.useState<Fila[]>([]); const [m, setM] = React.useState<Fila | null>(null); const [error, setError] = React.useState<string | null>(null);
  const cargar = React.useCallback(async () => { const { data } = await sb.from("epigrafes_iae").select("*").eq("empresa_id", empresa.id).order("codigo"); setLista(data ?? []); }, [sb, empresa.id]);
  React.useEffect(() => { cargar(); }, [cargar]);
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!m) return; setError(null);
    const p = { empresa_id: empresa.id, codigo: String(m.codigo).trim(), descripcion: m.descripcion, tipo: m.tipo, retencion_pct: m.tipo === "empresarial" ? 0 : Number(m.retencion_pct), fecha_alta: m.fecha_alta || null, activo: m.activo !== false };
    const { error } = m.id ? await sb.from("epigrafes_iae").update(p).eq("id", m.id) : await sb.from("epigrafes_iae").insert(p);
    if (error) return setError(error.code === "23505" ? "Ya existe un epígrafe con ese código." : error.message);
    toast.ok("Epígrafe guardado"); setM(null); cargar();
  }
  async function borrar(id: string) { const { error } = await sb.from("epigrafes_iae").delete().eq("id", id); if (error) toast.error("No se puede borrar: está en uso. Desactívalo en su lugar."); else { toast.ok("Epígrafe eliminado"); cargar(); } }
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">Epígrafes del IAE</h2><p className="text-sm text-muted-foreground">Vincula servicios, facturas y gastos a su actividad. La retención sugerida depende del tipo.</p></div><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setM({ tipo: "profesional", retencion_pct: 15, codigo: "", descripcion: "" })}>Añadir</Button></div>
      {lista.length === 0 ? <EmptyState title="Sin epígrafes" text="Añade al menos tu epígrafe principal." /> : lista.map((x) => (
        <div key={t(x.id)} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-3 first:border-0">
          <button className="text-left" onClick={() => setM({ ...x })}><div className="font-medium">{x.codigo} · {x.descripcion}</div><div className="text-xs text-muted-foreground">{x.tipo} · retención {x.retencion_pct} %</div></button>
          <div className="flex items-center gap-2">{!x.activo && <Badge>Inactivo</Badge>}<button aria-label="Eliminar epígrafe" className="glass-icon-btn !h-9 !w-9" onClick={() => borrar(t(x.id))}><Trash2 className="h-4 w-4" /></button></div>
        </div>
      ))}
      <Modal open={!!m} onClose={() => setM(null)} title={m?.id ? "Editar epígrafe" : "Nuevo epígrafe"} size="sm">
        {m && <form onSubmit={guardar} className="space-y-3">
          <Field label="Código IAE"><Input required value={v(m.codigo)} onChange={(e) => setM({ ...m, codigo: e.target.value })} /></Field>
          <Field label="Descripción"><Input required value={v(m.descripcion)} onChange={(e) => setM({ ...m, descripcion: e.target.value })} /></Field>
          <Field label="Tipo de actividad"><Select value={v(m.tipo)} onChange={(e) => setM({ ...m, tipo: e.target.value })}><option value="profesional">Profesional</option><option value="empresarial">Empresarial</option><option value="agricola">Agrícola</option><option value="ganadera">Ganadera</option></Select></Field>
          {m.tipo !== "empresarial" && <Field label="Retención por defecto" hint="15 % general · 7 % nuevos autónomos · 1/2 % agrícola"><Select value={String(m.retencion_pct)} onChange={(e) => setM({ ...m, retencion_pct: e.target.value })}>{[15, 7, 2, 1].map((n) => <option key={n} value={n}>{n} %</option>)}</Select></Field>}
          <Field label="Fecha de alta"><Input type="date" value={v(m.fecha_alta)} onChange={(e) => setM({ ...m, fecha_alta: e.target.value })} /></Field>
          <ErrorBox message={error} /><div className="flex justify-end gap-2"><Button onClick={() => setM(null)}>Cancelar</Button><Button type="submit" variant="primary">Guardar</Button></div>
        </form>}
      </Modal>
    </Card>
  );
}

function CatalogoTab() {
  const { empresa } = useEmpresa(); const sb = useSupabase(); const toast = useToast();
  const [lista, setLista] = React.useState<Fila[]>([]); const [eps, setEps] = React.useState<Fila[]>([]); const [m, setM] = React.useState<Fila | null>(null); const [error, setError] = React.useState<string | null>(null);
  const cargar = React.useCallback(async () => {
    const [a, b] = await Promise.all([sb.from("productos_servicios").select("*").eq("empresa_id", empresa.id).order("descripcion"), sb.from("epigrafes_iae").select("id,codigo,descripcion").eq("empresa_id", empresa.id)]);
    setLista(a.data ?? []); setEps(b.data ?? []);
  }, [sb, empresa.id]);
  React.useEffect(() => { cargar(); }, [cargar]);
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!m) return; setError(null);
    const p = { empresa_id: empresa.id, referencia: m.referencia || null, descripcion: m.descripcion, precio: Number(m.precio) || 0, iva_pct: Number(m.iva_pct), exento: !!m.exento, epigrafe_id: m.epigrafe_id || null, activo: true };
    const { error } = m.id ? await sb.from("productos_servicios").update(p).eq("id", m.id) : await sb.from("productos_servicios").insert(p);
    if (error) return setError(error.message);
    toast.ok("Servicio guardado"); setM(null); cargar();
  }
  async function borrar(id: string) { const { error } = await sb.from("productos_servicios").delete().eq("id", id); if (error) toast.error(error.message); else cargar(); }
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">Catálogo de servicios</h2><p className="text-sm text-muted-foreground">Conceptos habituales con precio, IVA y epígrafe predefinidos.</p></div><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setM({ iva_pct: 21, precio: 0, descripcion: "" })}>Añadir</Button></div>
      {lista.length === 0 ? <EmptyState title="Catálogo vacío" /> : lista.map((x) => (
        <div key={t(x.id)} className="flex items-center justify-between gap-2 border-t border-white/10 py-3 first:border-0">
          <button className="text-left" onClick={() => setM({ ...x })}><div className="font-medium">{x.descripcion}</div><div className="text-xs text-muted-foreground">{x.referencia ?? "—"} · IVA {x.exento ? "exento" : x.iva_pct + " %"}</div></button>
          <div className="flex items-center gap-3"><span className="num font-semibold">{eur(Number(x.precio ?? 0))}</span><button aria-label="Eliminar servicio" className="glass-icon-btn !h-9 !w-9" onClick={() => borrar(t(x.id))}><Trash2 className="h-4 w-4" /></button></div>
        </div>
      ))}
      <Modal open={!!m} onClose={() => setM(null)} title={m?.id ? "Editar servicio" : "Nuevo servicio"} size="sm">
        {m && <form onSubmit={guardar} className="space-y-3">
          <Field label="Descripción"><Input required value={v(m.descripcion)} onChange={(e) => setM({ ...m, descripcion: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Referencia"><Input value={v(m.referencia)} onChange={(e) => setM({ ...m, referencia: e.target.value })} /></Field>
            <Field label="Precio base (€)"><Input type="number" step="0.01" min="0" value={v(m.precio)} onChange={(e) => setM({ ...m, precio: e.target.value })} /></Field>
            <Field label="IVA"><Select value={String(m.iva_pct)} onChange={(e) => setM({ ...m, iva_pct: e.target.value })}>{[21, 10, 4, 0].map((n) => <option key={n} value={n}>{n} %</option>)}</Select></Field>
            <Field label="Epígrafe IAE"><Select value={v(m.epigrafe_id)} onChange={(e) => setM({ ...m, epigrafe_id: e.target.value })}><option value="">Sin epígrafe</option>{eps.map((x) => <option key={t(x.id)} value={v(x.id)}>{x.codigo}</option>)}</Select></Field>
          </div>
          <label className="flex items-center gap-2 px-1 text-sm"><input type="checkbox" checked={!!m.exento} onChange={(e) => setM({ ...m, exento: e.target.checked })} /> Operación exenta de IVA</label>
          <ErrorBox message={error} /><div className="flex justify-end gap-2"><Button onClick={() => setM(null)}>Cancelar</Button><Button type="submit" variant="primary">Guardar</Button></div>
        </form>}
      </Modal>
    </Card>
  );
}

/* ------------------------------------------------------------------ Series */
function SeriesTab() {
  const { empresa } = useEmpresa(); const sb = useSupabase(); const toast = useToast();
  const [series, setSeries] = React.useState<Fila[]>([]);
  const [tipo, setTipo] = React.useState("factura"); const [prefijo, setPrefijo] = React.useState("F-"); const [anio, setAnio] = React.useState(String(new Date().getFullYear()));
  const cargar = React.useCallback(async () => { const { data } = await sb.from("series_numeracion").select("*").eq("empresa_id", empresa.id).order("anio", { ascending: false }); setSeries(data ?? []); }, [sb, empresa.id]);
  React.useEffect(() => { cargar(); }, [cargar]);
  async function aplicar(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await sb.rpc("configurar_serie", { p_empresa: empresa.id, p_tipo: tipo, p_prefijo: prefijo.toUpperCase(), p_anio: Number(anio) });
    if (error) return toast.error(error.message);
    toast.ok("Serie configurada"); cargar();
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <h2 className="mb-1 font-semibold">Configurar serie</h2>
        <p className="mb-3 text-sm text-muted-foreground">La numeración es correlativa y no admite saltos. El prefijo solo se puede cambiar antes de emitir el primer documento del año. Formato: <b>{prefijo.toUpperCase()}{anio}-0001</b></p>
        <form onSubmit={aplicar} className="grid gap-3 sm:grid-cols-3">
          <Field label="Tipo"><Select value={tipo} onChange={(e) => { setTipo(e.target.value); setPrefijo({ factura: "F-", presupuesto: "P-", albaran: "A-", rectificativa: "R-" }[e.target.value] ?? "F-"); }}><option value="factura">Factura</option><option value="presupuesto">Presupuesto</option><option value="albaran">Albarán</option><option value="rectificativa">Rectificativa</option></Select></Field>
          <Field label="Prefijo"><Input value={prefijo} maxLength={7} onChange={(e) => setPrefijo(e.target.value)} /></Field>
          <Field label="Año"><Input type="number" value={anio} onChange={(e) => setAnio(e.target.value)} /></Field>
          <div className="sm:col-span-3 flex justify-end"><Button type="submit" variant="primary">Aplicar</Button></div>
        </form>
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">Series existentes</h2>
        {series.length === 0 ? <p className="text-sm text-muted-foreground">Aún no has emitido documentos.</p> : series.map((s) => (
          <div key={t(s.id)} className="flex items-center justify-between border-t border-white/10 py-2 text-sm first:border-0"><span>{s.tipo} · {s.anio}</span><span className="num">{s.prefijo}{s.anio}-{String(s.ultimo_numero).padStart(4, "0")} <span className="text-muted-foreground">(último)</span></span></div>
        ))}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Cuotas de autónomo */
function CuotasTab() {
  const { empresa, perfil } = useEmpresa(); const sb = useSupabase(); const toast = useToast();
  const anio = new Date().getFullYear();
  const [lista, setLista] = React.useState<Fila[]>([]);
  const cargar = React.useCallback(async () => { const { data } = await sb.from("cuotas_autonomo").select("*").eq("empresa_id", empresa.id).gte("periodo", `${anio}-01-01`).order("periodo"); setLista(data ?? []); }, [sb, empresa.id, anio]);
  React.useEffect(() => { cargar(); }, [cargar]);
  async function generar() {
    const importe = Number(perfil?.cuota_mensual_reta ?? 0);
    if (!importe) return toast.error("Indica la cuota mensual en Perfil fiscal.");
    const existentes = new Set(lista.map((x) => String(x.periodo).slice(0, 7)));
    const filas = [];
    for (let m = 1; m <= new Date().getMonth() + 1; m++) { const p = `${anio}-${String(m).padStart(2, "0")}`; if (!existentes.has(p)) filas.push({ empresa_id: empresa.id, periodo: `${p}-01`, importe }); }
    if (filas.length === 0) return toast.ok("Ya tienes todas las cuotas hasta este mes.");
    const { error } = await sb.from("cuotas_autonomo").insert(filas);
    if (error) return toast.error(error.message);
    toast.ok(`${filas.length} cuotas generadas`); cargar();
  }
  async function pagada(x: Fila) { await sb.from("cuotas_autonomo").update({ pagada: !x.pagada, fecha_pago: x.pagada ? null : new Date().toISOString().slice(0, 10) }).eq("id", x.id); cargar(); }
  const total = lista.reduce((s, x) => s + Number(x.importe), 0);
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Cuotas de autónomos {anio}</h2><p className="text-sm text-muted-foreground">Gasto deducible en IRPF: se resta del rendimiento neto en el modelo 130. Total {eur(total)}</p></div><Button variant="primary" onClick={generar}>Generar meses que faltan</Button></div>
      {lista.length === 0 ? <EmptyState title="Sin cuotas registradas" /> : lista.map((x) => (
        <div key={t(x.id)} className="flex items-center justify-between border-t border-white/10 py-2 text-sm first:border-0"><span>{fechaES(t(x.periodo)).slice(3)}</span><span className="num">{eur(Number(x.importe ?? 0))}</span><button onClick={() => pagada(x)}><Badge tone={x.pagada ? "ok" : "warn"}>{x.pagada ? "Pagada" : "Pendiente"}</Badge></button></div>
      ))}
    </Card>
  );
}

/* ------------------------------------------------------------------ Auditoría */
function AuditoriaTab() {
  const { empresa } = useEmpresa(); const sb = useSupabase();
  const [filas, setFilas] = React.useState<Fila[]>([]); const [ent, setEnt] = React.useState("todas");
  const [res, setRes] = React.useState<ResultadoCadena | null>(null); const [verificando, setVerificando] = React.useState(false); const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => { (async () => {
    let q = sb.from("audit_log").select("id,entidad,accion,created_at,hash").eq("empresa_id", empresa.id).order("id", { ascending: false }).limit(60);
    if (ent !== "todas") q = q.eq("entidad", ent);
    const { data } = await q; setFilas(data ?? []);
  })(); }, [sb, empresa.id, ent]);
  async function verificar() {
    setVerificando(true); setErr(null); setRes(null);
    try {
      const { data: { session } } = await sb.auth.getSession();
      const LIM = 3000;
      const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/audit_log?empresa_id=eq.${empresa.id}&order=id.asc&limit=${LIM}&select=id,empresa_id,entidad,entidad_id,accion,datos_antes,datos_despues,created_at,hash_anterior,hash`,
        { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${session?.access_token}` } });
      if (!r.ok) throw new Error(`Error ${r.status} al leer el registro`);
      const lista = filasDesdeJson(parseJsonRaw(await r.text()));
      setRes(await verificarCadena(lista, lista.length < LIM));
    } catch (e) { setErr(e instanceof Error ? e.message : "No se pudo verificar"); }
    setVerificando(false);
  }
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-semibold">Integridad del registro de auditoría</h2><p className="text-sm text-muted-foreground">Cada evento enlaza con el anterior mediante SHA-256. Se recalcula en tu navegador: si alguien alterara un registro, se vería aquí.</p></div>
        <Button variant="primary" icon={<ShieldCheck className="h-4 w-4" />} loading={verificando} onClick={verificar}>Verificar cadena</Button>
      </Card>
      <ErrorBox message={err} />
      {res && <Card><div className="flex flex-wrap items-center gap-2"><Badge tone={res.fallos.length === 0 ? "ok" : "bad"}>{res.fallos.length === 0 ? "Cadena íntegra" : `${res.fallos.length} incidencias`}</Badge><span className="text-sm text-muted-foreground">{res.total} registros · {res.enlacesOk} enlaces correctos · {res.huellasOk} huellas recalculadas{res.completa ? "" : " (ventana parcial)"}</span></div>{res.fallos.slice(0, 10).map((f) => <div key={f.id + f.tipo} className="mt-2 text-sm text-red-300">#{f.id}: {f.detalle}</div>)}</Card>}
      <Card>
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Últimos eventos</h2>
          <Select className="!w-auto" value={ent} onChange={(e) => setEnt(e.target.value)}><option value="todas">Todas</option><option value="documentos">Documentos</option><option value="documento_lineas">Líneas</option><option value="terceros">Contactos</option><option value="pagos">Cobros</option><option value="gastos">Gastos</option></Select></div>
        <div className="overflow-x-auto"><table className="glass-table"><thead><tr><th>#</th><th>Fecha</th><th>Entidad</th><th>Acción</th><th>Huella</th></tr></thead>
          <tbody>{filas.map((f) => <tr key={t(f.id)}><td>{f.id}</td><td>{String(f.created_at).slice(0, 19).replace("T", " ")}</td><td>{f.entidad}</td><td><Badge tone={f.accion === "DELETE" ? "bad" : f.accion === "INSERT" ? "ok" : "info"}>{f.accion}</Badge></td><td className="font-mono text-xs">{String(f.hash).slice(0, 12)}…</td></tr>)}</tbody></table></div>
      </Card>
    </div>
  );
}