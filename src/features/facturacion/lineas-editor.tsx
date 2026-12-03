"use client";
import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Card, IconButton, Input, Select } from "@/components/glass";
import { eur, num2 } from "@/lib/utils";
import { Autocompletar } from "./autocompletar";
import { calcularLinea } from "./calculo";
import { lineaVacia } from "./datos";
import {
  IRPF_OPCIONES, IVA_OPCIONES, TIPO_OPERACION_LABEL, numTexto,
  type Epigrafe, type IrpfPct, type IvaPct, type LineaForm, type Producto, type TipoOperacion,
} from "./tipos";

type Props = {
  lineas: LineaForm[];
  onCambio: (l: LineaForm[]) => void;
  productos: Producto[];
  epigrafes: Epigrafe[];
  /** Cliente con recargo de equivalencia (se aplica automáticamente a las líneas nuevas). */
  clienteRecargo: boolean;
  /** Epígrafe por defecto de las líneas nuevas. */
  epigrafeDefecto: string | null;
  /** Retención (%) sugerida para un epígrafe, ya considerando el interruptor "aplicar retención". */
  retencionPara: (epigrafeId: string | null) => IrpfPct;
  disabled?: boolean;
};

export function LineasEditor({ lineas, onCambio, productos, epigrafes, clienteRecargo, epigrafeDefecto, retencionPara, disabled }: Props) {
  const opcionesCatalogo = React.useMemo(
    () => productos.map((p) => ({ id: p.id, etiqueta: p.descripcion, detalle: `${p.referencia ? p.referencia + " · " : ""}${num2(p.precio)} €` })),
    [productos],
  );

  const cambiar = (key: string, parche: Partial<LineaForm>) => onCambio(lineas.map((l) => (l.key === key ? { ...l, ...parche } : l)));
  const quitar = (key: string) => onCambio(lineas.filter((l) => l.key !== key));
  const anadir = () =>
    onCambio([...lineas, lineaVacia({ epigrafe_id: epigrafeDefecto, recargo: clienteRecargo, irpf: retencionPara(epigrafeDefecto) })]);

  const elegirProducto = (key: string, id: string) => {
    const p = productos.find((x) => x.id === id);
    if (!p) return;
    const epi = p.epigrafe_id ?? epigrafeDefecto;
    const iva = (IVA_OPCIONES.includes(Number(p.iva_pct) as IvaPct) ? Number(p.iva_pct) : 21) as IvaPct;
    cambiar(key, {
      producto_id: p.id,
      concepto: p.descripcion,
      precio: numTexto(p.precio),
      iva,
      exento: p.exento,
      tipo_operacion: p.exento ? "exento" : "general",
      epigrafe_id: epi,
      irpf: retencionPara(epi),
    });
  };

  return (
    <div className="grid gap-3">
      {lineas.length === 0 && (
        <Card className="text-center text-sm text-muted-foreground">Todavía no hay líneas. Añade la primera para empezar.</Card>
      )}
      {lineas.map((l, i) => {
        const c = calcularLinea(l);
        const sinIva = l.exento || l.tipo_operacion !== "general";
        return (
          <Card key={l.key} className="grid gap-3">
            <div className="flex items-start gap-2">
              <span className="num mt-2.5 w-6 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <Autocompletar
                  valor={l.concepto}
                  onCambio={(v) => cambiar(l.key, { concepto: v, producto_id: null })}
                  opciones={opcionesCatalogo}
                  onElegir={(o) => elegirProducto(l.key, o.id)}
                  placeholder="Concepto (escribe para buscar en el catálogo)"
                  ariaLabel={`Concepto de la línea ${i + 1}`}
                  disabled={disabled}
                  minCaracteres={1}
                />
              </div>
              {!disabled && (
                <IconButton label={`Quitar línea ${i + 1}`} onClick={() => quitar(l.key)}>
                  <Trash2 className="h-4 w-4" />
                </IconButton>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              <Campo etiqueta="Cantidad">
                <Input inputMode="decimal" value={l.cantidad} disabled={disabled} onChange={(e) => cambiar(l.key, { cantidad: e.target.value })} />
              </Campo>
              <Campo etiqueta="Precio (€)">
                <Input inputMode="decimal" value={l.precio} disabled={disabled} onChange={(e) => cambiar(l.key, { precio: e.target.value })} />
              </Campo>
              <Campo etiqueta="Dto. (%)">
                <Input inputMode="decimal" value={l.descuento} disabled={disabled} placeholder="0" onChange={(e) => cambiar(l.key, { descuento: e.target.value })} />
              </Campo>
              <Campo etiqueta="IVA">
                <Select value={sinIva ? 0 : l.iva} disabled={disabled || sinIva} onChange={(e) => cambiar(l.key, { iva: Number(e.target.value) as IvaPct })}>
                  {IVA_OPCIONES.map((v) => <option key={v} value={v}>{v} %</option>)}
                </Select>
              </Campo>
              <Campo etiqueta="Retención IRPF">
                <Select value={l.irpf} disabled={disabled} onChange={(e) => cambiar(l.key, { irpf: Number(e.target.value) as IrpfPct })}>
                  {IRPF_OPCIONES.map((v) => <option key={v} value={v}>{v} %</option>)}
                </Select>
              </Campo>
              <Campo etiqueta="Importe línea">
                <div className="num flex h-[2.75rem] items-center justify-end px-2 text-sm font-semibold">{eur(c.total)}</div>
              </Campo>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Campo etiqueta="Tipo de operación">
                <Select
                  value={l.tipo_operacion}
                  disabled={disabled}
                  onChange={(e) => {
                    const op = e.target.value as TipoOperacion;
                    cambiar(l.key, { tipo_operacion: op, exento: op === "exento" ? true : op === "general" ? l.exento : false });
                  }}
                >
                  {(Object.keys(TIPO_OPERACION_LABEL) as TipoOperacion[]).map((k) => <option key={k} value={k}>{TIPO_OPERACION_LABEL[k]}</option>)}
                </Select>
              </Campo>
              <Campo etiqueta="Epígrafe IAE">
                <Select
                  value={l.epigrafe_id ?? ""}
                  disabled={disabled}
                  onChange={(e) => {
                    const v = e.target.value || null;
                    cambiar(l.key, { epigrafe_id: v, irpf: retencionPara(v) });
                  }}
                >
                  <option value="">Sin epígrafe</option>
                  {epigrafes.map((ep) => <option key={ep.id} value={ep.id}>{ep.codigo} · {ep.descripcion}</option>)}
                </Select>
              </Campo>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2 pb-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={l.exento} disabled={disabled || l.tipo_operacion !== "general"} onChange={(e) => cambiar(l.key, { exento: e.target.checked })} />
                  Exento de IVA
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={l.recargo} disabled={disabled || sinIva} onChange={(e) => cambiar(l.key, { recargo: e.target.checked })} />
                  Recargo equiv.{c.recargoPct ? ` ${num2(c.recargoPct)} %` : ""}
                </label>
              </div>
            </div>
          </Card>
        );
      })}
      {!disabled && (
        <div>
          <Button icon={<Plus className="h-4 w-4" />} onClick={anadir}>Añadir línea</Button>
        </div>
      )}
    </div>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="glass-label">{etiqueta}</span>
      {children}
    </div>
  );
}
