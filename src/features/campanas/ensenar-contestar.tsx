"use client";
import * as React from "react";
import { GraduationCap } from "lucide-react";
import { Button, ErrorBox, Field, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { anonimizarEjemplo, contieneImportes, huellaEjemplo } from "@/lib/campanas/ejemplos";

const MIN = 10;
const MAX = 4000;

type Props = {
  /** Se llama tras guardar para que la lista de ejemplos se recargue. */
  onGuardado: () => Promise<void> | void;
};

/** «Enséñale a contestar»: pegas el mensaje de un cliente y cómo le contestaste; la IA lo usa como ejemplo de tu estilo. */
export function FormEnsenarContestar({ onGuardado }: Props) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();

  const [cliente, setCliente] = React.useState("");
  const [respuesta, setRespuesta] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [guardado, setGuardado] = React.useState(false);

  const clienteLimpio = cliente.trim();
  const respuestaLimpia = respuesta.trim();
  const conImportes = contieneImportes(clienteLimpio) || contieneImportes(respuestaLimpia);
  const valido =
    clienteLimpio.length >= MIN && respuestaLimpia.length >= MIN && clienteLimpio.length <= MAX && respuestaLimpia.length <= MAX && !conImportes;

  if (!puedeEscribir) return null;

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!valido || guardando) return;
    setGuardando(true);
    setError(null);
    setGuardado(false);
    try {
      const c = anonimizarEjemplo(clienteLimpio).slice(0, MAX);
      const r = anonimizarEjemplo(respuestaLimpia).slice(0, MAX);
      const huella = await huellaEjemplo(c, r);
      const { error: errIns } = await sb
        .from("campana_aprendizaje")
        .insert({ empresa_id: empresa.id, cliente: c, respuesta: r, huella, activo: true });
      if (errIns) {
        if ((errIns as { code?: string }).code === "23505") throw new Error("Ese ejemplo ya estaba guardado.");
        throw new Error(errMsg(errIns));
      }
      setCliente("");
      setRespuesta("");
      setGuardado(true);
      await onGuardado();
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void guardar(e)}
      className="mb-4 space-y-3 rounded-2xl border border-orange-400/25 bg-orange-500/[0.05] p-4"
      aria-label="Enséñale a contestar"
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-orange-200">
        <GraduationCap className="h-4 w-4" aria-hidden /> Enséñale a contestar
      </div>
      <p className="text-xs text-muted-foreground">
        Pega un mensaje de un cliente y la respuesta que le diste. Se guardan sin teléfonos ni correos y la IA los usará como ejemplo de tu forma de
        contestar. Sin importes: no debe aprender precios.
      </p>
      {error && (
        <div role="alert">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Field label="Mensaje del cliente">
          <Textarea rows={5} value={cliente} onChange={(e) => setCliente(e.target.value)} maxLength={MAX} placeholder="Lo que te escribió el cliente…" />
        </Field>
        <Field label="Tu respuesta">
          <Textarea rows={5} value={respuesta} onChange={(e) => setRespuesta(e.target.value)} maxLength={MAX} placeholder="Lo que le contestaste, sin la firma…" />
        </Field>
      </div>
      {conImportes && (
        <p role="alert" className="text-xs text-orange-200">
          Quita los importes (€) del texto: la IA no debe aprender precios.
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-emerald-300" aria-live="polite">
          {guardado ? "Guardado. La IA ya puede usarlo." : ""}
        </span>
        <Button type="submit" variant="primary" loading={guardando} disabled={!valido}>
          Guardar ejemplo
        </Button>
      </div>
    </form>
  );
}
