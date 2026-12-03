"use client";
import * as React from "react";
import { UserPlus, X } from "lucide-react";
import { Button, ErrorBox, Field, IconButton, Input, Modal } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Autocompletar } from "./autocompletar";
import { mensajeError } from "./datos";
import type { Tercero } from "./tipos";

/** Selector de cliente con búsqueda y alta rápida. */
export function SelectorCliente({
  clientes, valor, onElegir, onCreado, disabled,
}: {
  clientes: Tercero[];
  valor: string | null;
  onElegir: (c: Tercero | null) => void;
  onCreado: (c: Tercero) => void;
  disabled?: boolean;
}) {
  const actual = clientes.find((c) => c.id === valor) ?? null;
  const [texto, setTexto] = React.useState(actual?.nombre ?? "");
  const [alta, setAlta] = React.useState(false);

  React.useEffect(() => {
    setTexto(actual?.nombre ?? "");
  }, [actual?.id, actual?.nombre]);

  const opciones = React.useMemo(
    () => clientes.map((c) => ({ id: c.id, etiqueta: c.nombre, detalle: c.nif ?? undefined })),
    [clientes],
  );

  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Autocompletar
            valor={texto}
            onCambio={(v) => {
              setTexto(v);
              if (actual && v !== actual.nombre) onElegir(null);
            }}
            opciones={opciones}
            onElegir={(o) => {
              const c = clientes.find((x) => x.id === o.id) ?? null;
              if (c) {
                setTexto(c.nombre);
                onElegir(c);
              }
            }}
            placeholder="Buscar cliente por nombre o NIF…"
            ariaLabel="Cliente"
            disabled={disabled}
            maxResultados={8}
          />
        </div>
        {actual && !disabled && (
          <IconButton
            label="Quitar cliente"
            onClick={() => {
              setTexto("");
              onElegir(null);
            }}
          >
            <X className="h-4 w-4" />
          </IconButton>
        )}
        {!disabled && (
          <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setAlta(true)} aria-label="Nuevo cliente">
            <span className="hidden sm:inline">Nuevo</span>
          </Button>
        )}
      </div>
      {actual && (
        <p className="mt-1 px-1 text-xs text-muted-foreground">
          {[actual.nif, [actual.direccion, actual.cp, actual.ciudad].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "Sin datos fiscales"}
          {actual.recargo_equivalencia ? " · Recargo de equivalencia" : ""}
        </p>
      )}
      <AltaRapidaCliente
        abierto={alta}
        onCerrar={() => setAlta(false)}
        onCreado={(c) => {
          onCreado(c);
          setTexto(c.nombre);
          onElegir(c);
          setAlta(false);
        }}
      />
    </>
  );
}

const FORM_VACIO = { nombre: "", nif: "", email: "", telefono: "", direccion: "", cp: "", ciudad: "", provincia: "", dias: "30", recargo: false };

function AltaRapidaCliente({ abierto, onCerrar, onCreado }: { abierto: boolean; onCerrar: () => void; onCreado: (c: Tercero) => void }) {
  const { empresa } = useEmpresa();
  const sb = useSupabase();
  const toast = useToast();
  const [f, setF] = React.useState(FORM_VACIO);
  const [error, setError] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  React.useEffect(() => {
    if (abierto) {
      setF(FORM_VACIO);
      setError(null);
    }
  }, [abierto]);

  const guardar = async () => {
    if (!f.nombre.trim()) return setError("El nombre o razón social es obligatorio");
    setGuardando(true);
    setError(null);
    const dias = Math.min(365, Math.max(0, Math.round(Number(f.dias) || 30)));
    const { data, error: e } = await sb
      .from("terceros")
      .insert({
        empresa_id: empresa.id,
        tipo: "cliente",
        nombre: f.nombre.trim(),
        nif: f.nif.trim().toUpperCase() || null,
        email: f.email.trim() || null,
        telefono: f.telefono.trim() || null,
        direccion: f.direccion.trim() || null,
        cp: f.cp.trim() || null,
        ciudad: f.ciudad.trim() || null,
        provincia: f.provincia.trim() || null,
        condiciones_pago_dias: dias,
        recargo_equivalencia: f.recargo,
      })
      .select("*")
      .single();
    setGuardando(false);
    if (e) {
      setError(e.code === "23505" ? "Ya existe un cliente con ese NIF" : mensajeError(e));
      return;
    }
    toast.ok("Cliente creado");
    onCreado(data as Tercero);
  };

  const set = (k: keyof typeof FORM_VACIO) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title="Nuevo cliente"
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar}>Crear cliente</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre o razón social *" className="sm:col-span-2"><Input value={f.nombre} onChange={set("nombre")} autoFocus /></Field>
        <Field label="NIF / CIF"><Input value={f.nif} onChange={set("nif")} autoCapitalize="characters" /></Field>
        <Field label="Teléfono (WhatsApp)"><Input value={f.telefono} onChange={set("telefono")} inputMode="tel" /></Field>
        <Field label="Email" className="sm:col-span-2"><Input type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Dirección" className="sm:col-span-2"><Input value={f.direccion} onChange={set("direccion")} /></Field>
        <Field label="Código postal"><Input value={f.cp} onChange={set("cp")} inputMode="numeric" /></Field>
        <Field label="Ciudad"><Input value={f.ciudad} onChange={set("ciudad")} /></Field>
        <Field label="Provincia"><Input value={f.provincia} onChange={set("provincia")} /></Field>
        <Field label="Días de pago"><Input value={f.dias} onChange={set("dias")} inputMode="numeric" /></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={f.recargo} onChange={(e) => setF((x) => ({ ...x, recargo: e.target.checked }))} className="h-4 w-4 accent-orange-500" />
          Sujeto a recargo de equivalencia
        </label>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
