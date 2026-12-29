"use client";
/** Checklist de montaje y equipos instalados de una obra. */
import * as React from "react";
import { Check, Plus } from "lucide-react";
import { Button, Card, ErrorBox, Field, Input, Modal, Select, Textarea } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { num1, salKg } from "@/lib/piscinas/calculos";
import { camposDe } from "@/lib/piscinas/checklist";
import { anadirPaso, borrarFila, comprobar, crearChecklist, listar, listarPasos, marcarPaso } from "@/lib/piscinas/servicio";
import { TIPOS_EQUIPO, type Equipo, type Obra, type Paso, type TipoEquipo } from "@/lib/piscinas/tipos";
import { esquemaEquipo, primerError } from "@/lib/piscinas/validacion";
import { cn, fechaES, hoyISO } from "@/lib/utils";
import { BotonBorrar, Cargando, useCarga } from "./comun";

const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

function FilaPaso({ paso, obra, puede, onCambio }: { paso: Paso; obra: Obra; puede: boolean; onCambio: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const campos = camposDe(paso.clave);
  const [datos, setDatos] = React.useState<Record<string, string>>(() => Object.fromEntries(Object.entries(paso.datos).map(([k, v]) => [k, String(v).replace(".", ",")])));
  const [ocupado, setOcupado] = React.useState(false);
  const hecho = Boolean(paso.completado_at);
  const sal = salKg(obra.volumen_m3, obra.sal_objetivo_gl);

  async function guardar(marcado: boolean) {
    setOcupado(true);
    try {
      await marcarPaso(sb, paso, marcado, datos);
      // El caudal medido en la puesta en marcha sirve para la filtración si la ficha no tenía ninguno.
      const caudal = Number((datos.caudal_m3h ?? "").replace(",", "."));
      if (marcado && caudal > 0 && obra.caudal_m3h === null) {
        comprobar(await sb.from("piscina_obras").update({ caudal_m3h: caudal }).eq("id", obra.id));
      }
      toast.ok("Paso guardado");
      onCambio();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setOcupado(false);
    }
  }

  const input = (k: string, etiqueta: string, ayuda?: string) => (
    <Field label={etiqueta} hint={ayuda}>
      <Input inputMode="decimal" value={datos[k] ?? ""} disabled={!puede} onChange={(e) => setDatos((d) => ({ ...d, [k]: e.target.value }))} />
    </Field>
  );
  const select = (k: string, etiqueta: string, opciones: [string, string][]) => (
    <Field label={etiqueta}>
      <Select value={datos[k] ?? ""} disabled={!puede} onChange={(e) => setDatos((d) => ({ ...d, [k]: e.target.value }))}>
        <option value="">Sin anotar</option>
        {opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </Select>
    </Field>
  );

  return (
    <li>
      <Card>
        <button type="button" role="checkbox" aria-checked={hecho} disabled={!puede || ocupado} onClick={() => guardar(!hecho)} className="flex w-full items-center gap-3 py-1 text-left">
          <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl border", hecho ? "border-green-400/50 bg-green-500/25 text-green-200" : "border-white/25")}>
            {hecho && <Check className="h-5 w-5" />}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{paso.titulo}</span>
            {paso.completado_at && <span className="num text-xs text-muted-foreground">Hecho el {fechaHora(paso.completado_at)}</span>}
          </span>
        </button>
        {campos.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {campos.includes("presion") && input("presion_bar", paso.clave === "puesta_marcha" ? "Presión filtro (bar)" : "Presión (bar)")}
            {campos.includes("resultado") && select("resultado", "Resultado", [["correcta", "Sin fugas"], ["fugas", "Con fugas"]])}
            {campos.includes("sal") && input("sal_kg", "Sal añadida (kg)", sal === null ? undefined : `Calculado: ${num1(sal)} kg`)}
            {campos.includes("caudal") && input("caudal_m3h", "Caudal (m³/h)")}
            {campos.includes("valvulas") && select("valvulas", "Válvulas", [["correctas", "Funcionan bien"], ["revisar", "Revisar"]])}
            {puede && <Button className="col-span-2" loading={ocupado} onClick={() => guardar(hecho)}>Guardar datos</Button>}
          </div>
        )}
        {puede && !paso.clave && (
          <div className="mt-2">
            <BotonBorrar texto="Quitar paso" onBorrar={async () => { try { await borrarFila(sb, "piscina_pasos", paso.id); onCambio(); } catch (e) { toast.error(errMsg(e)); } }} />
          </div>
        )}
      </Card>
    </li>
  );
}

const VACIO = { tipo: "bomba", marca: "", modelo: "", numero_serie: "", fecha_instalacion: "", notas: "" };

function ModalEquipo({ abierto, obra, equipo, onCerrar, onGuardado }: { abierto: boolean; obra: Obra; equipo: Equipo | null; onCerrar: () => void; onGuardado: () => void }) {
  const sb = useSupabase();
  const [f, setF] = React.useState(VACIO);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!abierto) return;
    setError(null);
    setF(equipo ? {
      tipo: equipo.tipo, marca: equipo.marca ?? "", modelo: equipo.modelo ?? "", numero_serie: equipo.numero_serie ?? "",
      fecha_instalacion: equipo.fecha_instalacion ?? "", notas: equipo.notas ?? "",
    } : { ...VACIO, fecha_instalacion: hoyISO() });
  }, [abierto, equipo]);
  const campo = (c: keyof typeof VACIO) => ({
    value: f[c],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [c]: e.target.value })),
  });

  async function guardar() {
    const r = esquemaEquipo.safeParse(f);
    if (!r.success) return setError(primerError(r.error));
    try {
      comprobar(equipo
        ? await sb.from("piscina_equipos").update(r.data).eq("id", equipo.id)
        : await sb.from("piscina_equipos").insert({ ...r.data, empresa_id: obra.empresa_id, obra_id: obra.id }));
      onGuardado();
      onCerrar();
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <Modal open={abierto} onClose={onCerrar} title={equipo ? "Editar equipo" : "Añadir equipo"} footer={<Button variant="primary" className="!py-3" onClick={guardar}>Guardar equipo</Button>}>
      <div className="grid gap-3">
        <Field label="Equipo"><Select {...campo("tipo")}>{Object.entries(TIPOS_EQUIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Marca"><Input {...campo("marca")} /></Field>
        <Field label="Modelo"><Input {...campo("modelo")} /></Field>
        <Field label="Número de serie"><Input {...campo("numero_serie")} /></Field>
        <Field label="Fecha de instalación"><Input type="date" {...campo("fecha_instalacion")} /></Field>
        <Field label="Notas"><Textarea rows={2} {...campo("notas")} /></Field>
        <ErrorBox message={error} />
      </div>
    </Modal>
  );
}

export function TabMontaje({ obra, onCambio }: { obra: Obra; onCambio: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const puede = usePuedeEscribir();
  const [titulo, setTitulo] = React.useState("");
  const [editando, setEditando] = React.useState<Equipo | "nuevo" | null>(null);
  const pasos = useCarga(() => listarPasos(sb, obra.id), [sb, obra.id]);
  const equipos = useCarga(() => listar<Equipo>(sb, "piscina_equipos", obra.id, "created_at"), [sb, obra.id]);
  if (!pasos.datos || !equipos.datos) return <Cargando error={pasos.error ?? equipos.error} />;
  const lista = pasos.datos;
  const hechos = lista.filter((p) => p.completado_at).length;

  async function intentar(f: () => Promise<void>, despues: () => void) {
    try {
      await f();
      despues();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <div className="grid gap-5">
      <section>
        <h2 className="mb-2 text-base font-semibold">Checklist <span className="num text-sm text-muted-foreground">{hechos}/{lista.length}</span></h2>
        <ul className="grid gap-2">
          {lista.map((p) => <FilaPaso key={p.id} paso={p} obra={obra} puede={puede} onCambio={() => { pasos.recargar(); onCambio(); }} />)}
        </ul>
        {puede && (
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void intentar(() => anadirPaso(sb, obra.empresa_id, obra.id, titulo, Math.max(0, ...lista.map((p) => p.orden)) + 1), () => { setTitulo(""); pasos.recargar(); });
            }}
          >
            <Input placeholder="Añadir paso propio" aria-label="Nuevo paso" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
            <Button type="submit" aria-label="Añadir paso" icon={<Plus className="h-5 w-5" />} />
          </form>
        )}
        {puede && !lista.some((p) => p.clave) && (
          <Button className="mt-2" onClick={() => intentar(() => crearChecklist(sb, obra.empresa_id, obra.id), pasos.recargar)}>Cargar pasos estándar</Button>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">Equipos instalados</h2>
        <ul className="grid gap-2">
          {equipos.datos.map((q) => (
            <li key={q.id}>
              <Card>
                <div className="text-sm font-semibold">{TIPOS_EQUIPO[q.tipo as TipoEquipo]}</div>
                <div className="text-sm">{[q.marca, q.modelo].filter(Boolean).join(" ") || "Sin marca ni modelo"}</div>
                <div className="num text-xs text-muted-foreground">N.º serie: {q.numero_serie ?? "—"} · Instalado: {fechaES(q.fecha_instalacion)}</div>
                {q.notas && <div className="mt-1 text-xs text-muted-foreground">{q.notas}</div>}
                {puede && (
                  <div className="mt-2 flex gap-2">
                    <Button onClick={() => setEditando(q)}>Editar</Button>
                    <BotonBorrar onBorrar={() => intentar(() => borrarFila(sb, "piscina_equipos", q.id), equipos.recargar)} />
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
        {equipos.datos.length === 0 && <p className="text-sm text-muted-foreground">Sin equipos anotados.</p>}
        {puede && <Button variant="primary" className="mt-3 w-full !py-3" icon={<Plus className="h-4 w-4" />} onClick={() => setEditando("nuevo")}>Añadir equipo</Button>}
      </section>
      <ModalEquipo abierto={editando !== null} obra={obra} equipo={editando === "nuevo" ? null : editando} onCerrar={() => setEditando(null)} onGuardado={equipos.recargar} />
    </div>
  );
}
