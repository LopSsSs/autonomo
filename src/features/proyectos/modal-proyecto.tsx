"use client";
import * as React from "react";
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg, nulo, numForm } from "@/features/panel/comun";
import { ESTADO_PROYECTO_LABEL, type EstadoProyecto, type Proyecto, type TerceroMin } from "./tipos";

type Form = { nombre: string; tercero_id: string; descripcion: string; estado: EstadoProyecto; horas: string; tarifa: string };

const vacio: Form = { nombre: "", tercero_id: "", descripcion: "", estado: "activo", horas: "", tarifa: "" };

/** Alta y edición de proyectos. */
export function ModalProyecto({
  abierto, onCerrar, proyecto, clientes, onGuardado,
}: {
  abierto: boolean;
  onCerrar: () => void;
  proyecto: Proyecto | null;
  clientes: TerceroMin[];
  onGuardado: () => void;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [f, setF] = React.useState<Form>(vacio);
  const [intento, setIntento] = React.useState(false);
  const [guardando, setGuardando] = React.useState(false);
  const [confirmarBorrado, setConfirmarBorrado] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!abierto) return;
    setF(proyecto ? {
      nombre: proyecto.nombre,
      tercero_id: proyecto.tercero_id ?? "",
      descripcion: proyecto.descripcion ?? "",
      estado: proyecto.estado,
      horas: proyecto.horas_presupuestadas === null ? "" : String(proyecto.horas_presupuestadas).replace(".", ","),
      tarifa: proyecto.tarifa_hora === null ? "" : String(proyecto.tarifa_hora).replace(".", ","),
    } : vacio);
    setIntento(false);
    setConfirmarBorrado(false);
    setError(null);
  }, [abierto, proyecto]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const horas = numForm(f.horas);
  const tarifa = numForm(f.tarifa);
  const errNombre = intento && f.nombre.trim() === "" ? "El nombre es obligatorio." : undefined;
  const errHoras = f.horas.trim() !== "" && (horas === null || horas < 0) ? "Indica un número de horas válido." : undefined;
  const errTarifa = f.tarifa.trim() !== "" && (tarifa === null || tarifa < 0) ? "Indica una tarifa válida." : undefined;

  const guardar = async () => {
    setIntento(true);
    if (f.nombre.trim() === "" || errHoras || errTarifa) return;
    setGuardando(true);
    setError(null);
    const fila = {
      nombre: f.nombre.trim(),
      tercero_id: f.tercero_id || null,
      descripcion: nulo(f.descripcion),
      estado: f.estado,
      horas_presupuestadas: horas,
      tarifa_hora: tarifa,
    };
    const { error: e } = proyecto
      ? await sb.from("proyectos").update(fila).eq("id", proyecto.id)
      : await sb.from("proyectos").insert({ ...fila, empresa_id: empresa.id });
    setGuardando(false);
    if (e) return setError(errMsg(e));
    toast.ok(proyecto ? "Proyecto actualizado" : "Proyecto creado");
    onGuardado();
    onCerrar();
  };

  const eliminar = async () => {
    if (!proyecto) return;
    setGuardando(true);
    const { error: e } = await sb.from("proyectos").delete().eq("id", proyecto.id);
    setGuardando(false);
    if (e) {
      setConfirmarBorrado(false);
      return setError(/foreign key/i.test(e.message) ? "No se puede eliminar: tiene tareas, horas o documentos asociados. Ciérralo en su lugar." : errMsg(e));
    }
    toast.ok("Proyecto eliminado");
    onGuardado();
    onCerrar();
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={proyecto ? "Editar proyecto" : "Nuevo proyecto"}
      footer={
        <>
          {proyecto && (
            confirmarBorrado
              ? <Button variant="danger" loading={guardando} onClick={eliminar}>Confirmar eliminación</Button>
              : <Button variant="ghost" onClick={() => setConfirmarBorrado(true)}>Eliminar</Button>
          )}
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando && !confirmarBorrado} onClick={guardar}>{proyecto ? "Guardar" : "Crear proyecto"}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre *" error={errNombre} className="sm:col-span-2">
          <Input value={f.nombre} onChange={(e) => set("nombre", e.target.value)} autoFocus />
        </Field>
        <Field label="Cliente">
          <Select value={f.tercero_id} onChange={(e) => set("tercero_id", e.target.value)}>
            <option value="">Sin cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </Select>
        </Field>
        <Field label="Estado">
          <Select value={f.estado} onChange={(e) => set("estado", e.target.value as EstadoProyecto)}>
            {(Object.keys(ESTADO_PROYECTO_LABEL) as EstadoProyecto[]).map((s) => <option key={s} value={s}>{ESTADO_PROYECTO_LABEL[s]}</option>)}
          </Select>
        </Field>
        <Field label="Horas presupuestadas" error={errHoras}>
          <Input inputMode="decimal" value={f.horas} onChange={(e) => set("horas", e.target.value)} placeholder="40" />
        </Field>
        <Field label="Tarifa por hora (€)" error={errTarifa} hint="Se aplica a las horas que registres y al facturarlas.">
          <Input inputMode="decimal" value={f.tarifa} onChange={(e) => set("tarifa", e.target.value)} placeholder="45" />
        </Field>
        <Field label="Descripción" className="sm:col-span-2">
          <Textarea value={f.descripcion} onChange={(e) => set("descripcion", e.target.value)} rows={3} />
        </Field>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
