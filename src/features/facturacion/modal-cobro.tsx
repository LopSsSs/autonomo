"use client";
import * as React from "react";
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, hoyISO } from "@/lib/utils";
import { mensajeError } from "./datos";
import { MEDIO_PAGO_LABEL, numTexto, parseNum, type Documento, type MedioPago } from "./tipos";

/** Registro de un cobro sobre una factura emitida. Los errores de la BD (p. ej. efectivo ≥ 1.000 €) se muestran tal cual. */
export function ModalCobro({
  abierto, onCerrar, doc, pendiente, onRegistrado,
}: {
  abierto: boolean;
  onCerrar: () => void;
  doc: Documento;
  pendiente: number;
  onRegistrado: () => void | Promise<void>;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const [importe, setImporte] = React.useState("");
  const [fecha, setFecha] = React.useState(hoyISO());
  const [medio, setMedio] = React.useState<MedioPago>("transferencia");
  const [notas, setNotas] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  React.useEffect(() => {
    if (!abierto) return;
    setImporte(numTexto(pendiente > 0 ? pendiente : doc.total));
    setFecha(hoyISO());
    setMedio("transferencia");
    setNotas("");
    setError(null);
  }, [abierto, pendiente, doc.total]);

  const valor = parseNum(importe);
  const efectivoAlto = medio === "efectivo" && valor >= 1000;

  const guardar = async () => {
    if (!(valor > 0)) return setError("Indica un importe mayor que cero");
    setGuardando(true);
    setError(null);
    const { error: e } = await sb.from("pagos").insert({
      empresa_id: doc.empresa_id,
      documento_id: doc.id,
      importe: valor,
      fecha,
      medio,
      notas: notas.trim() || null,
    });
    setGuardando(false);
    if (e) return setError(mensajeError(e));
    toast.ok("Cobro registrado");
    await onRegistrado();
    onCerrar();
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={`Registrar cobro · ${doc.numero_completo ?? ""}`}
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar}>Registrar cobro</Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">
        Total {eur(doc.total)} · pendiente de cobro <strong className="num text-foreground">{eur(pendiente)}</strong>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Importe cobrado (€)">
          <Input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} autoFocus />
        </Field>
        <Field label="Fecha del cobro">
          <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Field>
        <Field label="Medio de pago" className="sm:col-span-2" hint={efectivoAlto ? "Atención: la ley prohíbe cobros en efectivo de 1.000 € o más (sanción del 25 %). Puedes registrarlo, pero consúltalo." : undefined}>
          <Select value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
            {(Object.keys(MEDIO_PAGO_LABEL) as MedioPago[]).map((m) => <option key={m} value={m}>{MEDIO_PAGO_LABEL[m]}</option>)}
          </Select>
        </Field>
        <Field label="Notas" className="sm:col-span-2">
          <Textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} />
        </Field>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
