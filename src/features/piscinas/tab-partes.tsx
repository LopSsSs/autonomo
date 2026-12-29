"use client";
import * as React from "react";
import { Copy, MessageCircle, Plus } from "lucide-react";
import { Button, Card, ErrorBox, Field, Input, Modal, Textarea } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { num1 } from "@/lib/piscinas/calculos";
import { resumenParte } from "@/lib/piscinas/resumen";
import { borrarParte, comprobar, listar } from "@/lib/piscinas/servicio";
import type { Obra, Parte } from "@/lib/piscinas/tipos";
import { esquemaParte, primerError } from "@/lib/piscinas/validacion";
import { fechaES, hoyISO } from "@/lib/utils";
import { BotonBorrar, Cargando, useCarga } from "./comun";
import { Galeria } from "./fotos";

const VACIO = { fecha: "", horas: "", trabajo: "", materiales: "", incidencias: "" };

function ModalParte({ abierto, obra, parte, onCerrar, onGuardado }: { abierto: boolean; obra: Obra; parte: Parte | null; onCerrar: () => void; onGuardado: () => void }) {
  const sb = useSupabase();
  const [f, setF] = React.useState(VACIO);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!abierto) return;
    setError(null);
    setF(parte ? {
      fecha: parte.fecha, horas: parte.horas === null ? "" : String(parte.horas).replace(".", ","), trabajo: parte.trabajo,
      materiales: parte.materiales ?? "", incidencias: parte.incidencias ?? "",
    } : { ...VACIO, fecha: hoyISO() });
  }, [abierto, parte]);
  const campo = (c: keyof typeof VACIO) => ({ value: f[c], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [c]: e.target.value })) });

  async function guardar() {
    const r = esquemaParte.safeParse(f);
    if (!r.success) return setError(primerError(r.error));
    try {
      comprobar(parte
        ? await sb.from("piscina_partes").update(r.data).eq("id", parte.id)
        : await sb.from("piscina_partes").insert({ ...r.data, empresa_id: obra.empresa_id, obra_id: obra.id }));
      onGuardado();
      onCerrar();
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <Modal open={abierto} onClose={onCerrar} title={parte ? "Editar parte" : "Nuevo parte"} footer={<Button variant="primary" className="!py-3" onClick={guardar}>Guardar parte</Button>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fecha"><Input type="date" {...campo("fecha")} /></Field>
        <Field label="Horas"><Input inputMode="decimal" {...campo("horas")} /></Field>
        <Field label="Trabajo realizado *" className="col-span-2"><Textarea rows={4} {...campo("trabajo")} /></Field>
        <Field label="Materiales usados" className="col-span-2"><Textarea rows={2} {...campo("materiales")} /></Field>
        <Field label="Incidencias" className="col-span-2"><Textarea rows={2} {...campo("incidencias")} /></Field>
        <div className="col-span-2"><ErrorBox message={error} /></div>
      </div>
    </Modal>
  );
}

export function TabPartes({ obra }: { obra: Obra }) {
  const sb = useSupabase();
  const toast = useToast();
  const puede = usePuedeEscribir();
  const [editando, setEditando] = React.useState<Parte | "nuevo" | null>(null);
  const [fotosDe, setFotosDe] = React.useState<string | null>(null);
  const { datos, error, recargar } = useCarga(() => listar<Parte>(sb, "piscina_partes", obra.id, "fecha"), [sb, obra.id]);
  if (!datos) return <Cargando error={error} />;

  async function copiar(p: Parte) {
    try {
      await navigator.clipboard.writeText(resumenParte(obra, p));
      toast.ok("Resumen copiado");
    } catch {
      toast.error("No se pudo copiar. Usa el botón de WhatsApp.");
    }
  }

  return (
    <div className="grid gap-3">
      {puede && <Button variant="primary" className="!py-3" icon={<Plus className="h-4 w-4" />} onClick={() => setEditando("nuevo")}>Nuevo parte</Button>}
      {datos.length === 0 && <p className="text-sm text-muted-foreground">Sin partes todavía. Crea uno por cada visita.</p>}
      {datos.map((p) => (
        <Card key={p.id}>
          <div className="num text-sm font-semibold">{fechaES(p.fecha)}{p.horas !== null ? ` · ${num1(Number(p.horas))} h` : ""}</div>
          <p className="mt-1 whitespace-pre-wrap text-sm">{p.trabajo}</p>
          {p.materiales && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">Materiales: {p.materiales}</p>}
          {p.incidencias && <p className="mt-1 whitespace-pre-wrap text-xs text-amber-200">Incidencias: {p.incidencias}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button icon={<Copy className="h-4 w-4" />} onClick={() => copiar(p)}>Copiar resumen</Button>
            <a className="glass-btn !justify-center" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(resumenParte(obra, p))}`}>
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
            <Button onClick={() => setFotosDe((x) => (x === p.id ? null : p.id))}>{fotosDe === p.id ? "Ocultar fotos" : "Fotos"}</Button>
            {puede && <Button onClick={() => setEditando(p)}>Editar</Button>}
          </div>
          {puede && (
            <div className="mt-2">
              <BotonBorrar texto="Borrar parte" onBorrar={async () => { try { await borrarParte(sb, p.id); recargar(); } catch (e) { toast.error(errMsg(e)); } }} />
            </div>
          )}
          {fotosDe === p.id && <div className="mt-3"><Galeria obra={obra} parteId={p.id} /></div>}
        </Card>
      ))}
      <ModalParte abierto={editando !== null} obra={obra} parte={editando === "nuevo" ? null : editando} onCerrar={() => setEditando(null)} onGuardado={recargar} />
    </div>
  );
}
