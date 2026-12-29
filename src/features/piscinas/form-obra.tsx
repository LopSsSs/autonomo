"use client";
import * as React from "react";
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg, numForm } from "@/features/panel/comun";
import { num1, volumenM3 } from "@/lib/piscinas/calculos";
import { guardarObra } from "@/lib/piscinas/servicio";
import { ESTADOS, FORMAS, type Forma, type Obra } from "@/lib/piscinas/tipos";
import { hoyISO } from "@/lib/utils";

const CAMPOS = ["nombre", "direccion", "fecha", "forma", "tipo_vaso", "largo", "ancho", "profundidad", "estado", "caudal_m3h", "sal_objetivo_gl", "notas"] as const;
type Form = Record<(typeof CAMPOS)[number], string>;

const aForm = (o: Obra | null): Form => {
  const base = Object.fromEntries(CAMPOS.map((c) => [c, ""])) as Form;
  if (!o) return { ...base, fecha: hoyISO(), forma: "rectangular", estado: "pendiente", sal_objetivo_gl: "4" };
  for (const c of CAMPOS) base[c] = o[c] === null ? "" : typeof o[c] === "number" ? String(o[c]).replace(".", ",") : String(o[c]);
  return base;
};

export function FormObra({ abierto, obra, onCerrar, onGuardada }: { abierto: boolean; obra: Obra | null; onCerrar: () => void; onGuardada: (o: Obra) => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [f, setF] = React.useState<Form>(() => aForm(obra));
  const [error, setError] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  React.useEffect(() => {
    if (abierto) { setF(aForm(obra)); setError(null); }
  }, [abierto, obra]);

  const campo = (c: keyof Form) => ({
    value: f[c],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [c]: e.target.value })),
  });
  const volumen = volumenM3(f.forma as Forma, numForm(f.largo), numForm(f.ancho), numForm(f.profundidad));

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      const o = await guardarObra(sb, empresa.id, f, obra);
      toast.ok(obra ? "Obra guardada" : "Obra creada");
      onGuardada(o);
      onCerrar();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={obra ? "Editar obra" : "Nueva obra"}
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar} className="!py-3">Guardar obra</Button>
        </>
      }
    >
      <div className="grid grid-cols-6 gap-3">
        <Field label="Cliente o nombre de la obra *" className="col-span-6"><Input {...campo("nombre")} /></Field>
        <Field label="Dirección" className="col-span-6"><Input {...campo("direccion")} /></Field>
        <Field label="Fecha" className="col-span-3"><Input type="date" {...campo("fecha")} /></Field>
        <Field label="Estado" className="col-span-3">
          <Select {...campo("estado")}>{Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Forma" className="col-span-3">
          <Select {...campo("forma")}>{Object.entries(FORMAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Tipo de vaso" className="col-span-3"><Input placeholder="Gresite, liner…" {...campo("tipo_vaso")} /></Field>
        <Field label="Largo (m)" className="col-span-2"><Input inputMode="decimal" {...campo("largo")} /></Field>
        <Field label="Ancho (m)" className="col-span-2"><Input inputMode="decimal" {...campo("ancho")} /></Field>
        <Field label="Prof. media (m)" className="col-span-2"><Input inputMode="decimal" {...campo("profundidad")} /></Field>
        <div className="col-span-6 rounded-2xl bg-white/5 px-4 py-3 text-sm">
          Volumen: <strong className="num text-base">{volumen === null ? "—" : `${num1(volumen)} m³`}</strong>
          {(f.forma === "rinon" || f.forma === "libre") && <span className="block text-xs text-muted-foreground">Aproximado para esta forma.</span>}
        </div>
        <Field label="Caudal bomba (m³/h)" className="col-span-3"><Input inputMode="decimal" {...campo("caudal_m3h")} /></Field>
        <Field label="Sal objetivo (g/L)" className="col-span-3"><Input inputMode="decimal" {...campo("sal_objetivo_gl")} /></Field>
        <Field label="Notas" className="col-span-6"><Textarea rows={3} {...campo("notas")} /></Field>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
