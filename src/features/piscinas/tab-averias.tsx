"use client";
import * as React from "react";
import { Plus } from "lucide-react";
import { Button, Card, ErrorBox, Field, Input, Modal, Textarea } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { borrarFila, comprobar, listar } from "@/lib/piscinas/servicio";
import type { Averia, Obra } from "@/lib/piscinas/tipos";
import { esquemaAveria, primerError } from "@/lib/piscinas/validacion";
import { fechaES, hoyISO } from "@/lib/utils";
import { BotonBorrar, Cargando, useCarga } from "./comun";

const VACIO = { fecha: "", sintoma: "", causa: "", solucion: "" };

export function TabAverias({ obra }: { obra: Obra }) {
  const sb = useSupabase();
  const toast = useToast();
  const puede = usePuedeEscribir();
  const [editando, setEditando] = React.useState<Averia | "nueva" | null>(null);
  const [f, setF] = React.useState(VACIO);
  const [error, setError] = React.useState<string | null>(null);
  const { datos, error: errorCarga, recargar } = useCarga(() => listar<Averia>(sb, "piscina_averias", obra.id, "fecha"), [sb, obra.id]);
  if (!datos) return <Cargando error={errorCarga} />;

  function abrir(a: Averia | "nueva") {
    setError(null);
    setF(a === "nueva" ? { ...VACIO, fecha: hoyISO() } : { fecha: a.fecha, sintoma: a.sintoma, causa: a.causa ?? "", solucion: a.solucion ?? "" });
    setEditando(a);
  }
  async function guardar() {
    const r = esquemaAveria.safeParse(f);
    if (!r.success) return setError(primerError(r.error));
    try {
      comprobar(editando && editando !== "nueva"
        ? await sb.from("piscina_averias").update(r.data).eq("id", editando.id)
        : await sb.from("piscina_averias").insert({ ...r.data, empresa_id: obra.empresa_id, obra_id: obra.id }));
      setEditando(null);
      recargar();
    } catch (e) {
      setError(errMsg(e));
    }
  }
  const campo = (c: keyof typeof VACIO) => ({ value: f[c], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [c]: e.target.value })) });

  return (
    <div className="grid gap-3">
      {puede && <Button variant="primary" className="!py-3" icon={<Plus className="h-4 w-4" />} onClick={() => abrir("nueva")}>Registrar avería</Button>}
      {datos.length === 0 && <p className="text-sm text-muted-foreground">Sin averías registradas en esta piscina.</p>}
      {datos.map((a) => (
        <Card key={a.id}>
          <div className="num text-xs text-muted-foreground">{fechaES(a.fecha)}</div>
          <p className="whitespace-pre-wrap text-sm font-semibold">{a.sintoma}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm">Causa: {a.causa ?? "sin determinar"}</p>
          <p className="whitespace-pre-wrap text-sm">Solución: {a.solucion ?? "pendiente"}</p>
          {puede && (
            <div className="mt-2 flex gap-2">
              <Button onClick={() => abrir(a)}>Editar</Button>
              <BotonBorrar onBorrar={async () => { try { await borrarFila(sb, "piscina_averias", a.id); recargar(); } catch (e) { toast.error(errMsg(e)); } }} />
            </div>
          )}
        </Card>
      ))}
      <Modal open={editando !== null} onClose={() => setEditando(null)} title="Avería" footer={<Button variant="primary" className="!py-3" onClick={guardar}>Guardar avería</Button>}>
        <div className="grid gap-3">
          <Field label="Fecha"><Input type="date" {...campo("fecha")} /></Field>
          <Field label="Síntoma *"><Textarea rows={2} {...campo("sintoma")} /></Field>
          <Field label="Causa encontrada"><Textarea rows={2} {...campo("causa")} /></Field>
          <Field label="Solución"><Textarea rows={2} {...campo("solucion")} /></Field>
          <ErrorBox message={error} />
        </div>
      </Modal>
    </div>
  );
}
