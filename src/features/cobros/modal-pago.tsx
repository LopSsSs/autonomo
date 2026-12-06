"use client";
import * as React from "react";
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, hoyISO } from "@/lib/utils";
import { errMsg, numForm } from "@/features/panel/comun";

export type MedioPago = "transferencia" | "efectivo" | "tarjeta" | "domiciliacion" | "bizum" | "otro";
const MEDIOS: { id: MedioPago; label: string }[] = [
  { id: "transferencia", label: "Transferencia" },
  { id: "efectivo", label: "Efectivo" },
  { id: "tarjeta", label: "Tarjeta" },
  { id: "domiciliacion", label: "Domiciliación" },
  { id: "bizum", label: "Bizum" },
  { id: "otro", label: "Otro" },
];

export type DocumentoACobrar = { id: string; numero: string; total: number; pendiente: number };

/**
 * Registra un cobro (insert en `pagos`). Los errores de la BD se muestran tal cual,
 * p. ej. el rechazo de cobros en efectivo de 1.000 € o más.
 */
export function ModalPago({
  empresaId, doc, onCerrar, onRegistrado,
}: {
  empresaId: string;
  doc: DocumentoACobrar | null;
  onCerrar: () => void;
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
    if (!doc) return;
    setImporte(String(doc.pendiente).replace(".", ","));
    setFecha(hoyISO());
    setMedio("transferencia");
    setNotas("");
    setError(null);
  }, [doc]);

  const valor = numForm(importe) ?? 0;
  const efectivoAlto = medio === "efectivo" && valor >= 1000;

  const guardar = async () => {
    if (!doc) return;
    if (!(valor > 0)) return setError("Indica un importe mayor que cero.");
    setGuardando(true);
    setError(null);
    const { error: e } = await sb.from("pagos").insert({
      empresa_id: empresaId,
      documento_id: doc.id,
      importe: valor,
      fecha,
      medio,
      notas: notas.trim() || null,
    });
    setGuardando(false);
    if (e) return setError(errMsg(e));
    toast.ok("Cobro registrado");
    await onRegistrado();
    onCerrar();
  };

  return (
    <Modal
      open={doc !== null}
      onClose={onCerrar}
      title={doc ? `Registrar cobro · ${doc.numero}` : "Registrar cobro"}
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar}>Registrar cobro</Button>
        </>
      }
    >
      {doc && (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            Total {eur(doc.total)} · pendiente <strong className="num text-foreground">{eur(doc.pendiente)}</strong>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Importe cobrado (€)">
              <Input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} autoFocus />
            </Field>
            <Field label="Fecha del cobro">
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Field>
            <Field
              label="Medio de pago"
              className="sm:col-span-2"
              hint={efectivoAlto ? "Atención: la ley prohíbe cobros en efectivo de 1.000 € o más (sanción del 25 %). Puedes registrarlo, pero consúltalo." : undefined}
            >
              <Select value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
                {MEDIOS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </Select>
            </Field>
            <Field label="Notas" className="sm:col-span-2">
              <Textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} />
            </Field>
          </div>
          <div className="mt-3"><ErrorBox message={error} /></div>
        </>
      )}
    </Modal>
  );
}
