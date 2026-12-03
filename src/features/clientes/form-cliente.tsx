"use client";
import * as React from "react";
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg } from "@/features/panel/comun";
import {
  filaDesdeForm, formDesdeTercero, formVacio, mensajeErrorTercero, TIPO_TERCERO_LABEL, validarTercero,
  type FormTercero, type Tercero, type TipoTercero,
} from "./tipos";

/** Alta y edición de un tercero (cliente, proveedor o ambos). */
export function FormCliente({
  abierto, onCerrar, tercero, tipoInicial = "cliente", onGuardado,
}: {
  abierto: boolean;
  onCerrar: () => void;
  tercero: Tercero | null;
  tipoInicial?: TipoTercero;
  onGuardado: (id: string) => void | Promise<void>;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [f, setF] = React.useState<FormTercero>(formVacio(tipoInicial));
  const [intento, setIntento] = React.useState(false);
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!abierto) return;
    setF(tercero ? formDesdeTercero(tercero) : { ...formVacio(tipoInicial), recargo_equivalencia: empresa.recargo_equivalencia });
    setIntento(false);
    setError(null);
  }, [abierto, tercero, tipoInicial, empresa.recargo_equivalencia]);

  const { errores, avisos } = React.useMemo(() => validarTercero(f), [f]);
  const set = <K extends keyof FormTercero>(k: K, v: FormTercero[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: keyof FormTercero) => (intento ? errores[k] : undefined);

  const guardar = async () => {
    setIntento(true);
    if (Object.keys(errores).length > 0) return;
    setGuardando(true);
    setError(null);
    const fila = filaDesdeForm(f);
    try {
      let id = tercero?.id ?? "";
      if (tercero) {
        const { error: e } = await sb.from("terceros").update(fila).eq("id", tercero.id);
        if (e) throw e;
      } else {
        const { data, error: e } = await sb.from("terceros").insert({ ...fila, empresa_id: empresa.id }).select("id").single();
        if (e) throw e;
        id = (data as { id: string }).id;
      }
      toast.ok(tercero ? "Contacto actualizado" : "Contacto creado");
      await onGuardado(id);
      onCerrar();
    } catch (e) {
      setError(mensajeErrorTercero(errMsg(e)));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      size="lg"
      title={tercero ? "Editar contacto" : "Nuevo contacto"}
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar}>{tercero ? "Guardar cambios" : "Crear contacto"}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tipo">
          <Select value={f.tipo} onChange={(e) => set("tipo", e.target.value as TipoTercero)}>
            {(Object.keys(TIPO_TERCERO_LABEL) as TipoTercero[]).map((t) => <option key={t} value={t}>{TIPO_TERCERO_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="NIF / CIF" error={err("nif")} hint={!err("nif") ? avisos.nif : undefined}>
          <Input value={f.nif} onChange={(e) => set("nif", e.target.value)} autoComplete="off" placeholder="B12345678" />
        </Field>
        <Field label="Nombre o razón social *" error={err("nombre")} className="sm:col-span-2">
          <Input value={f.nombre} onChange={(e) => set("nombre", e.target.value)} autoFocus={!tercero} />
        </Field>
        <Field label="Nombre comercial">
          <Input value={f.nombre_comercial} onChange={(e) => set("nombre_comercial", e.target.value)} />
        </Field>
        <Field label="Persona de contacto">
          <Input value={f.persona_contacto} onChange={(e) => set("persona_contacto", e.target.value)} />
        </Field>
        <Field label="Correo electrónico" error={err("email")}>
          <Input type="email" inputMode="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field label="Teléfono">
          <Input type="tel" inputMode="tel" value={f.telefono} onChange={(e) => set("telefono", e.target.value)} />
        </Field>
        <Field label="Dirección" className="sm:col-span-2">
          <Input value={f.direccion} onChange={(e) => set("direccion", e.target.value)} />
        </Field>
        <Field label="Código postal" hint={avisos.cp}>
          <Input inputMode="numeric" value={f.cp} onChange={(e) => set("cp", e.target.value)} />
        </Field>
        <Field label="Ciudad">
          <Input value={f.ciudad} onChange={(e) => set("ciudad", e.target.value)} />
        </Field>
        <Field label="Provincia">
          <Input value={f.provincia} onChange={(e) => set("provincia", e.target.value)} />
        </Field>
        <Field label="País (código de 2 letras)" error={err("pais")}>
          <Input value={f.pais} maxLength={2} onChange={(e) => set("pais", e.target.value.toUpperCase())} />
        </Field>
        <Field label="Condiciones de pago (días)" error={err("condiciones_pago_dias")} hint="El vencimiento de sus facturas se calcula a partir de este plazo.">
          <Input inputMode="numeric" value={f.condiciones_pago_dias} onChange={(e) => set("condiciones_pago_dias", e.target.value)} />
        </Field>
        <Field label="Forma de pago">
          <Input value={f.forma_pago} onChange={(e) => set("forma_pago", e.target.value)} placeholder="Transferencia, recibo domiciliado…" />
        </Field>
        <Field label="IBAN" error={err("iban")} className="sm:col-span-2">
          <Input value={f.iban} onChange={(e) => set("iban", e.target.value)} autoComplete="off" placeholder="ES00 0000 0000 0000 0000 0000" />
        </Field>
        <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 sm:col-span-2">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-orange-500" checked={f.recargo_equivalencia} onChange={(e) => set("recargo_equivalencia", e.target.checked)} />
          <span className="text-sm">
            <span className="font-medium">Recargo de equivalencia</span>
            <span className="block text-muted-foreground">Marca esta casilla si este cliente es un comerciante minorista acogido a ese régimen: sus facturas llevarán el recargo.</span>
          </span>
        </label>
        <Field label="Notas" className="sm:col-span-2">
          <Textarea value={f.notas} onChange={(e) => set("notas", e.target.value)} rows={2} />
        </Field>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
