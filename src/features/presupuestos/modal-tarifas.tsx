"use client";
import * as React from "react";
import { RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { Button, Field, Input, Modal } from "@/components/glass";
import { TARIFAS_FABRICA, misionesOctIniciales } from "@/lib/presupuestos/calculo";
import type { MisionOctId, TarifasConfig } from "@/lib/presupuestos/tipos";

type Props = {
  open: boolean;
  onClose: () => void;
  config: TarifasConfig;
  onGuardar: (nueva: TarifasConfig) => void;
  onRestaurar: () => void;
};

function leerNum(v: string, fallback = 0): number {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

export function ModalTarifas({ open, onClose, config, onGuardar, onRestaurar }: Props) {
  const [form, setForm] = React.useState<TarifasConfig>(config);
  const [errorLogo, setErrorLogo] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setForm(config);
      setErrorLogo(null);
    }
  }, [open, config]);

  const misionesMeta = React.useMemo(() => misionesOctIniciales(form.octPreciosMisiones), [form.octPreciosMisiones]);

  function setCampo<K extends keyof TarifasConfig>(k: K, val: TarifasConfig[K]) {
    setForm((prev) => ({ ...prev, [k]: val }));
  }

  function setPrecioMision(id: MisionOctId, precio: number) {
    setForm((prev) => ({
      ...prev,
      octPreciosMisiones: { ...prev.octPreciosMisiones, [id]: precio },
    }));
  }

  function subirLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setErrorLogo("Selecciona una imagen PNG o JPG.");
      return;
    }
    if (f.size > 1_200_000) {
      setErrorLogo("El logo supera 1,2 MB. Usa una imagen más ligera.");
      return;
    }
    setErrorLogo(null);
    const fr = new FileReader();
    fr.onload = () => setCampo("logoDataUrl", String(fr.result));
    fr.readAsDataURL(f);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tarifas base y marca del PDF"
      size="xl"
      footer={
        <>
          <Button
            variant="ghost"
            icon={<RotateCcw className="h-4 w-4" />}
            onClick={() => {
              onRestaurar();
              setForm(TARIFAS_FABRICA);
            }}
          >
            Restaurar fábrica
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            icon={<Save className="h-4 w-4" />}
            onClick={() => {
              onGuardar(form);
              onClose();
            }}
          >
            Guardar tarifas
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Marca y cabecera */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-naranja-300">Cabecera y marca del PDF</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mediador / Empresa (Decenal)">
              <Input value={form.mediadorNombre} onChange={(e) => setCampo("mediadorNombre", e.target.value)} />
            </Field>
            <Field label="CIF/NIF Mediador">
              <Input value={form.mediadorCif} onChange={(e) => setCampo("mediadorCif", e.target.value)} />
            </Field>
            <Field label="Autorización DGSyFP">
              <Input value={form.autorizacionDgs} onChange={(e) => setCampo("autorizacionDgs", e.target.value)} />
            </Field>
            <Field label="Compañía aseguradora por defecto">
              <Input value={form.companiaDefecto} onChange={(e) => setCampo("companiaDefecto", e.target.value)} />
            </Field>
            <Field label="Entidad OCT">
              <Input value={form.octEntidadNombre} onChange={(e) => setCampo("octEntidadNombre", e.target.value)} />
            </Field>
            <Field label="CIF Entidad OCT">
              <Input value={form.octEntidadCif} onChange={(e) => setCampo("octEntidadCif", e.target.value)} />
            </Field>
            <Field label="Web de contacto">
              <Input value={form.contactoWeb} onChange={(e) => setCampo("contactoWeb", e.target.value)} placeholder="www.ejemplo.es" />
            </Field>
            <Field label="Email / Teléfono">
              <div className="grid grid-cols-2 gap-2">
                <Input value={form.contactoEmail} onChange={(e) => setCampo("contactoEmail", e.target.value)} placeholder="Email" />
                <Input value={form.contactoTelefono} onChange={(e) => setCampo("contactoTelefono", e.target.value)} placeholder="Teléfono" />
              </div>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={subirLogo} />
            {form.logoDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.logoDataUrl} alt="Logo personalizado" className="h-12 w-12 rounded-xl bg-white/90 object-contain p-1" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-white/20 text-[11px] text-muted-foreground">
                Logo app
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium">Logo personalizado para propuestas PDF</div>
              <div className="text-[11px] text-muted-foreground">PNG o JPG (máx. 1,2 MB). Si no subes ninguno, se usará el logo de Autónomo.</div>
              {errorLogo && <div className="mt-1 text-xs text-red-300">{errorLogo}</div>}
            </div>
            <div className="flex gap-2">
              <Button icon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
                Subir logo
              </Button>
              {form.logoDataUrl && (
                <Button variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setCampo("logoDataUrl", null)}>
                  Quitar
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* Parámetros Seguro Decenal */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-naranja-300">Tarifa base Seguro Decenal</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Tasa base (%)">
              <Input type="number" step="0.01" value={form.tasaBasePct} onChange={(e) => setCampo("tasaBasePct", leerNum(e.target.value))} />
            </Field>
            <Field label="Prima mínima (€)">
              <Input type="number" step="10" value={form.primaMinima} onChange={(e) => setCampo("primaMinima", leerNum(e.target.value))} />
            </Field>
            <Field label="Impuestos IPS (%)">
              <Input type="number" step="0.01" value={form.impuestosPct} onChange={(e) => setCampo("impuestosPct", leerNum(e.target.value))} />
            </Field>
            <Field label="Gastos notariales (€)">
              <Input type="number" step="1" value={form.gastosNotariales} onChange={(e) => setCampo("gastosNotariales", leerNum(e.target.value))} />
            </Field>
            <Field label="Gastos técnicos (€)">
              <Input type="number" step="1" value={form.gastosTecnicos} onChange={(e) => setCampo("gastosTecnicos", leerNum(e.target.value))} />
            </Field>
            <Field label="Franquicia (%)">
              <Input type="number" step="0.1" value={form.franquiciaPct} onChange={(e) => setCampo("franquiciaPct", leerNum(e.target.value))} />
            </Field>
            <Field label="Franquicia máx. (€)">
              <Input type="number" step="100" value={form.franquiciaMax} onChange={(e) => setCampo("franquiciaMax", leerNum(e.target.value))} />
            </Field>
            <Field label="1er pago OCT inicio (%)">
              <Input type="number" step="1" value={form.primerPagoPct} onChange={(e) => setCampo("primerPagoPct", leerNum(e.target.value))} />
            </Field>
          </div>
        </section>

        {/* Parámetros OCT */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-naranja-300">Tarifa base OCT (sin IVA)</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Misión E (Estabilidad) €">
              <Input type="number" step="10" value={form.octMisionEBase} onChange={(e) => setCampo("octMisionEBase", leerNum(e.target.value))} />
            </Field>
            <Field label="Recargo obra empezada (Q) €">
              <Input type="number" step="10" value={form.octRecargoSinInicio} onChange={(e) => setCampo("octRecargoSinInicio", leerNum(e.target.value))} />
            </Field>
            <Field label="IVA OCT (%)">
              <Input type="number" step="1" value={form.octIvaPct} onChange={(e) => setCampo("octIvaPct", leerNum(e.target.value))} />
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {misionesMeta.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <div className="min-w-0 text-xs">
                  <span className="font-semibold text-naranja-300">{m.codigo}</span>{" "}
                  <span className="text-muted-foreground">{m.nombre}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Input
                    type="number"
                    step="10"
                    className="!w-24 !py-1 text-right text-xs"
                    value={form.octPreciosMisiones[m.id]}
                    onChange={(e) => setPrecioMision(m.id, leerNum(e.target.value))}
                  />
                  <span className="w-8 text-[11px] text-muted-foreground">
                    €{m.unidad === "ud" ? "/ud" : m.unidad === "mes" ? "/m" : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </Modal>
  );
}
