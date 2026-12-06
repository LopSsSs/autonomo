"use client";
import * as React from "react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { Button, Field, IconButton, Input, Modal, Select, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { encolar, esErrorRed, mensajeError } from "@/lib/offline/queue";
import { validarNif } from "@/lib/nif";
import {
  CATEGORIAS_GASTO, ETIQUETA_CATEGORIA, ETIQUETA_METODO, ETIQUETA_RETENCION, ETIQUETA_TIPO_DOC, METODOS_PAGO, TIPOS_DOCUMENTO,
  TIPOS_IVA, TIPOS_RETENCION,
  type BorradorGasto, type CategoriaGasto, type DesgloseIva, type MetodoPago, type OcrGuardado, type TipoDocumento, type TipoIva, type TipoRetencion,
} from "@/lib/scanner/tipos";
import { cn, eur, hoyISO } from "@/lib/utils";
import { Casilla, NumInput } from "./campos";
import { actualizarGasto, buscarDuplicado, eliminarGasto, guardarGasto, nuevoUuid } from "./guardar";
import {
  cuotaDe, evaluarBorrador, exigeJustificacion, ivaDeducible, sincronizarBien, tipoDocumentoEfectivo, totalesBorrador,
} from "./reglas";
import { LIMITE_LIBRE_AMORTIZACION } from "@/lib/fiscal/amortizacion";

export interface PropsRevision {
  onClose: () => void;
  /** Si se indica, se edita un gasto ya guardado; si no, es un alta (escaneada o manual). */
  gastoId?: string;
  /** Fila de `bienes_inversion` ya existente (solo edición). */
  bienId?: string | null;
  borradorInicial: BorradorGasto;
  /** Avisos del OCR (confianza baja, NIF dudoso…). */
  avisosIniciales?: string[];
  /** PDF a subir (alta). */
  pdf?: Blob | null;
  paginas?: number | null;
  ocr?: OcrGuardado | null;
  /** Ruta del PDF ya guardado (edición): habilita «Ver PDF». */
  archivoPath?: string | null;
  onVerPdf?: (path: string) => void;
  onGuardado: (r: { encolado: boolean; id: string }) => void;
  onEliminado?: () => void;
  /** Contenido extra al final (p. ej. la programación de la repetición del gasto). */
  extra?: React.ReactNode;
}

type Tono = "error" | "aviso" | "info";
const TONOS: Record<Tono, string> = {
  error: "border-red-400/30 bg-red-500/10 text-red-200",
  aviso: "border-orange-400/30 bg-orange-500/10 text-orange-200",
  info: "border-blue-300/25 bg-blue-400/10 text-blue-100",
};
function Caja({ tono, children, className }: { tono: Tono; children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border px-4 py-3 text-sm", TONOS[tono], className)}>{children}</div>;
}
function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 text-sm font-semibold">{titulo}</h3>
      {children}
    </section>
  );
}

interface Epigrafe { id: string; codigo: string; descripcion: string }

/** Pantalla de revisión (hoja de cristal) con todos los campos editables de un gasto. */
export function RevisionGasto(p: PropsRevision) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const edicion = !!p.gastoId;
  const idRef = React.useRef(p.gastoId ?? nuevoUuid());
  const hoy = React.useMemo(() => hoyISO(), []);

  const [b, setB] = React.useState<BorradorGasto>(() => sincronizarBien(p.borradorInicial));
  const [guardando, setGuardando] = React.useState(false);
  const [errorGuardado, setErrorGuardado] = React.useState<string | null>(null);
  const [epigrafes, setEpigrafes] = React.useState<Epigrafe[]>([]);
  const [duplicado, setDuplicado] = React.useState<{ fecha: string; total: number } | null>(null);

  const set = React.useCallback(<K extends keyof BorradorGasto>(k: K, v: BorradorGasto[K]) => {
    setB((prev) => sincronizarBien({ ...prev, [k]: v }));
  }, []);

  const filaIva = (i: number, cambio: Partial<DesgloseIva>, recalcular: boolean) =>
    setB((prev) => {
      const desglose = prev.desglose.map((d, j) => {
        if (j !== i) return d;
        const n = { ...d, ...cambio };
        return recalcular ? { ...n, cuota: cuotaDe(n.base, n.iva_pct) } : n;
      });
      return sincronizarBien({ ...prev, desglose });
    });

  /* Epígrafes IAE de la empresa */
  React.useEffect(() => {
    let vivo = true;
    sb.from("epigrafes_iae").select("id,codigo,descripcion").eq("empresa_id", empresa.id).eq("activo", true).order("codigo")
      .then(({ data }) => vivo && setEpigrafes((data as Epigrafe[] | null) ?? []));
    return () => { vivo = false; };
  }, [sb, empresa.id]);

  /* Aviso de duplicado (mismo NIF + nº de factura) */
  React.useEffect(() => {
    setDuplicado(null);
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    let vivo = true;
    const t = setTimeout(() => {
      buscarDuplicado(sb, empresa.id, b.proveedor_nif, b.numero_factura, p.gastoId).then((d) => vivo && setDuplicado(d));
    }, 500);
    return () => { vivo = false; clearTimeout(t); };
  }, [sb, empresa.id, b.proveedor_nif, b.numero_factura, p.gastoId]);

  const ev = React.useMemo(() => evaluarBorrador(b, hoy), [b, hoy]);
  const t = totalesBorrador(b);
  const ticket = tipoDocumentoEfectivo(b) === "ticket_simplificado";
  const nifProv = b.proveedor_nif.trim();
  const nifMal = nifProv !== "" && !validarNif(nifProv).valido;
  const bloqueado = ev.errores.length > 0 || duplicado !== null;

  const guardar = async () => {
    if (bloqueado || guardando) return;
    setGuardando(true);
    setErrorGuardado(null);
    const id = idRef.current;
    const alEncolar = async () => {
      await encolar({ id, empresaId: empresa.id, pdf: p.pdf ?? null, paginas: p.paginas ?? null, borrador: b, ocr: p.ocr ?? null });
      toast.ok("Sin conexión: gasto guardado en el dispositivo. Se sincronizará al volver la red.");
      p.onGuardado({ encolado: true, id });
    };
    try {
      if (edicion) {
        await actualizarGasto(sb, { id, empresaId: empresa.id, borrador: b, bienId: p.bienId ?? null });
        toast.ok("Gasto actualizado");
        p.onGuardado({ encolado: false, id });
      } else if (typeof navigator !== "undefined" && !navigator.onLine) {
        await alEncolar();
      } else {
        try {
          await guardarGasto(sb, { id, empresaId: empresa.id, borrador: b, pdf: p.pdf ?? null, paginas: p.paginas ?? null, ocr: p.ocr ?? null });
          toast.ok(b.bien ? "Gasto guardado y bien de inversión dado de alta" : "Gasto guardado");
          p.onGuardado({ encolado: false, id });
        } catch (e) {
          if (!esErrorRed(e)) throw e;
          await alEncolar();
        }
      }
    } catch (e) {
      setErrorGuardado(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    if (!p.gastoId || guardando) return;
    if (!window.confirm("¿Eliminar este gasto? Esta acción no se puede deshacer.")) return;
    setGuardando(true);
    setErrorGuardado(null);
    try {
      await eliminarGasto(sb, p.gastoId, p.archivoPath ?? null);
      toast.ok("Gasto eliminado");
      p.onEliminado?.();
    } catch (e) {
      setErrorGuardado(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const cerrar = () => !guardando && p.onClose();

  return (
    <Modal
      open
      onClose={cerrar}
      size="xl"
      title={edicion ? "Detalle del gasto" : "Revisar gasto"}
      footer={
        <>
          {edicion && (
            <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={eliminar} disabled={guardando} className="mr-auto">
              Eliminar
            </Button>
          )}
          <Button variant="ghost" onClick={cerrar} disabled={guardando}>Cancelar</Button>
          <Button variant="primary" onClick={guardar} loading={guardando} disabled={bloqueado}>
            {edicion ? "Guardar cambios" : "Guardar gasto"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {(p.avisosIniciales?.length ?? 0) > 0 && (
          <Caja tono="info">
            <div className="font-medium">Revisa lo que ha leído el escáner</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {p.avisosIniciales!.map((a) => <li key={a}>{a}</li>)}
            </ul>
          </Caja>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <FileText className="h-4 w-4" />
          {p.pdf ? <span>PDF listo para guardar{p.paginas ? ` · ${p.paginas} ${p.paginas === 1 ? "página" : "páginas"}` : ""}</span>
            : p.archivoPath ? <Button variant="ghost" className="!px-2 !py-1" onClick={() => p.onVerPdf?.(p.archivoPath!)}>Ver PDF</Button>
            : <span>Sin documento adjunto</span>}
        </div>
      </div>

      <Seccion titulo="Documento">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tipo de documento">
            <Select
              value={b.tipo_documento}
              onChange={(e) => {
                const tipo = e.target.value as TipoDocumento;
                setB((prev) => ({ ...prev, tipo_documento: tipo, nif_receptor_presente: tipo === "ticket_simplificado" ? false : true }));
              }}
            >
              {TIPOS_DOCUMENTO.map((x) => <option key={x} value={x}>{ETIQUETA_TIPO_DOC[x]}</option>)}
            </Select>
          </Field>
          <div className="flex items-end pb-2">
            <Casilla checked={b.nif_receptor_presente} onChange={(v) => set("nif_receptor_presente", v)} disabled={b.tipo_documento === "ticket_simplificado"}>
              Mi NIF/CIF ({empresa.nif}) figura como destinatario en el documento
            </Casilla>
          </div>
        </div>
        {ticket && (
          <Caja tono="aviso" className="mt-3">
            <strong>Ticket simplificado · IVA soportado NO deducible.</strong> La base de datos lo fuerza: solo la base cuenta como gasto.
            Si necesitas deducir el IVA, pide al proveedor una factura completa con tu NIF.
          </Caja>
        )}
      </Seccion>

      <Seccion titulo="Proveedor y factura">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Proveedor">
            <Input value={b.proveedor_nombre} onChange={(e) => set("proveedor_nombre", e.target.value)} placeholder="Razón social o nombre" />
          </Field>
          <Field label="NIF/CIF del proveedor" error={nifMal ? "No supera la validación del dígito de control: revísalo" : null}>
            <Input value={b.proveedor_nif} onChange={(e) => set("proveedor_nif", e.target.value.toUpperCase())} placeholder="B12345674" autoCapitalize="characters" />
          </Field>
          <Field label="Fecha">
            <Input type="date" value={b.fecha} max={hoy} onChange={(e) => set("fecha", e.target.value)} />
          </Field>
          <Field label="Número de factura / ticket">
            <Input value={b.numero_factura} onChange={(e) => set("numero_factura", e.target.value)} />
          </Field>
          <Field label="Concepto" className="sm:col-span-2">
            <Input value={b.concepto} onChange={(e) => set("concepto", e.target.value)} placeholder="Qué se ha comprado" />
          </Field>
        </div>
        {duplicado && (
          <Caja tono="error" className="mt-3">
            Ya hay un gasto de este proveedor con el mismo número de factura ({duplicado.fecha}, {eur(duplicado.total)}). No se puede guardar dos veces.
          </Caja>
        )}
      </Seccion>

      <Seccion titulo="IVA soportado">
        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_1fr_1fr_auto] gap-2 px-1 text-xs text-muted-foreground sm:grid">
            <span>Tipo</span><span>Base imponible</span><span>Cuota</span><span className="w-9" />
          </div>
          {b.desglose.map((d, i) => (
            <div key={i} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Select aria-label="Tipo de IVA" value={d.iva_pct} onChange={(e) => filaIva(i, { iva_pct: Number(e.target.value) as TipoIva }, true)}>
                {TIPOS_IVA.map((x) => <option key={x} value={x}>{x} %</option>)}
              </Select>
              <NumInput aria-label="Base imponible" value={d.base} onChange={(n) => filaIva(i, { base: n }, true)} />
              <NumInput aria-label="Cuota de IVA" value={d.cuota} onChange={(n) => filaIva(i, { cuota: n }, false)} />
              <IconButton label="Quitar fila de IVA" className="h-9 w-9" disabled={b.desglose.length === 1} onClick={() => setB((prev) => sincronizarBien({ ...prev, desglose: prev.desglose.filter((_, j) => j !== i) }))}>
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          ))}
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setB((prev) => ({ ...prev, desglose: [...prev.desglose, { iva_pct: 21, base: 0, cuota: 0 }] }))}>
            Añadir tipo de IVA
          </Button>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Recargo de equivalencia (€)" hint="Solo si el proveedor te lo repercute">
            <NumInput value={b.recargo_eq} onChange={(n) => set("recargo_eq", n)} />
          </Field>
        </div>
      </Seccion>

      <Seccion titulo="Retención de IRPF">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tipo de retención" hint="Profesional → modelo 111 · Alquiler → modelo 115">
            <Select value={b.tipo_retencion} onChange={(e) => set("tipo_retencion", e.target.value as TipoRetencion)}>
              {TIPOS_RETENCION.map((x) => <option key={x} value={x}>{ETIQUETA_RETENCION[x]}</option>)}
            </Select>
          </Field>
          <Field label="Importe retenido (€)">
            <NumInput
              value={b.retencion_irpf}
              onChange={(n) => setB((prev) => ({
                ...prev,
                retencion_irpf: n,
                tipo_retencion: n > 0 && prev.tipo_retencion === "ninguna" ? (prev.categoria === "alquiler" ? "alquiler" : "profesional") : prev.tipo_retencion,
              }))}
            />
          </Field>
        </div>
      </Seccion>

      <div className="glass-card mt-5 !p-4 text-sm">
        <div className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
          <span className="text-muted-foreground">Base imponible</span><span className="num text-right">{eur(t.base)}</span>
          <span className="text-muted-foreground">IVA{ivaDeducible(b) ? "" : " (no deducible)"}</span><span className="num text-right">{eur(t.cuota)}</span>
          {t.recargo > 0 && <><span className="text-muted-foreground">Recargo de equivalencia</span><span className="num text-right">{eur(t.recargo)}</span></>}
          <span className="font-semibold">Total factura</span><span className="num text-right font-semibold texto-acento">{eur(t.total)}</span>
          {t.retencion > 0 && <><span className="text-muted-foreground">Retención IRPF</span><span className="num text-right">− {eur(t.retencion)}</span>
            <span className="text-muted-foreground">A pagar al proveedor</span><span className="num text-right">{eur(t.liquido)}</span></>}
        </div>
      </div>

      <Seccion titulo="Pago y deducibilidad">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Medio de pago">
            <Select value={b.metodo_pago} onChange={(e) => set("metodo_pago", e.target.value as MetodoPago)}>
              {METODOS_PAGO.map((x) => <option key={x} value={x}>{ETIQUETA_METODO[x]}</option>)}
            </Select>
          </Field>
          <Field label="Categoría">
            <Select value={b.categoria} onChange={(e) => set("categoria", e.target.value as CategoriaGasto)}>
              {CATEGORIAS_GASTO.map((x) => <option key={x} value={x}>{ETIQUETA_CATEGORIA[x]}</option>)}
            </Select>
          </Field>
          <Field label="% deducible (IVA)" hint="100 si es íntegramente de la actividad">
            <NumInput value={b.deducible_pct} onChange={(n) => set("deducible_pct", n)} />
          </Field>
          <Field label="% deducible en IRPF" hint="Déjalo vacío si es el mismo. Turismo: 50 % en IVA y normalmente 0 % en IRPF; suministros de vivienda: 30 % × m² afectos">
            <Input inputMode="decimal" autoComplete="off" placeholder="= IVA" value={b.deducible_irpf_pct ?? ""} onChange={(e) => { const t = e.target.value.replace(",", ".").trim(); const v = t === "" ? null : Math.min(100, Math.max(0, Number(t))); set("deducible_irpf_pct", v === null || Number.isNaN(v) ? null : v); }} />
          </Field>
          <Field label="Tipo de operación" hint="Compra a proveedor de la UE o con inversión del sujeto pasivo: el IVA se autorrepercute">
            <Select value={b.operacion ?? "general"} onChange={(e) => set("operacion", e.target.value as NonNullable<BorradorGasto["operacion"]>)}>
              <option value="general">Normal (el proveedor repercute IVA)</option>
              <option value="intracomunitaria_roi">Compra intracomunitaria (ROI)</option>
              <option value="inversion_sujeto_pasivo">Inversión del sujeto pasivo</option>
            </Select>
          </Field>
          <Field label="Epígrafe del IAE" hint={epigrafes.length === 0 ? "Aún no has dado de alta epígrafes (Ajustes)" : undefined}>
            <Select value={b.epigrafe_id ?? ""} onChange={(e) => set("epigrafe_id", e.target.value || null)}>
              <option value="">Sin epígrafe</option>
              {epigrafes.map((x) => <option key={x.id} value={x.id}>{x.codigo} · {x.descripcion}</option>)}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Casilla checked={b.afecto_actividad} onChange={(v) => set("afecto_actividad", v)}>
              Afecto a la actividad económica (si no lo es, no será deducible)
            </Casilla>
          </div>
          <Field
            label={exigeJustificacion(b.categoria) ? "Justificación (obligatoria)" : "Justificación"}
            hint={exigeJustificacion(b.categoria) ? "Motivo, lugar y fecha del desplazamiento o la comida" : undefined}
            className="sm:col-span-2"
          >
            <Textarea value={b.justificacion} onChange={(e) => set("justificacion", e.target.value)} className="min-h-[64px]" />
          </Field>
          <Field label="Notas" className="sm:col-span-2">
            <Textarea value={b.notas} onChange={(e) => set("notas", e.target.value)} className="min-h-[64px]" />
          </Field>
        </div>
      </Seccion>

      {b.bien && (
        <Seccion titulo="Alta como bien de inversión">
          <Caja tono="info" className="mb-3">
            Equipos con base superior a {eur(LIMITE_LIBRE_AMORTIZACION)}: al guardar se dará de alta en bienes de inversión para amortizarlos
            (valor de adquisición = base más el IVA que no puedas deducir).
          </Caja>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Descripción del bien" className="sm:col-span-2">
              <Input value={b.bien.descripcion} onChange={(e) => setB((prev) => ({ ...prev, bien: prev.bien && { ...prev.bien, descripcion: e.target.value } }))} />
            </Field>
            <Field label="Vida útil (años)">
              <NumInput value={b.bien.vida_util_anios} onChange={(n) => setB((prev) => ({ ...prev, bien: prev.bien && { ...prev.bien, vida_util_anios: n } }))} />
            </Field>
            <Field label="Coeficiente anual máximo (%)" hint="Opcional: si lo dejas vacío se usa 1 / vida útil">
              <NumInput value={b.bien.coef_amortizacion_pct ?? 0} onChange={(n) => setB((prev) => ({ ...prev, bien: prev.bien && { ...prev.bien, coef_amortizacion_pct: n > 0 ? n : null } }))} />
            </Field>
            <Field label="Valor residual (€)">
              <NumInput value={b.bien.valor_residual} onChange={(n) => setB((prev) => ({ ...prev, bien: prev.bien && { ...prev.bien, valor_residual: n } }))} />
            </Field>
          </div>
        </Seccion>
      )}

      <div className="mt-5">
        <Casilla checked={b.validado} onChange={(v) => set("validado", v)}>
          Datos revisados y validados (solo los gastos validados cuentan en el panel y los modelos)
        </Casilla>
      </div>

      <div className="mt-4 space-y-2">
        {errorGuardado && <Caja tono="error">{errorGuardado}</Caja>}
        {ev.errores.length > 0 && (
          <Caja tono="error">
            <div className="font-medium">Corrige antes de guardar</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{ev.errores.map((x) => <li key={x}>{x}</li>)}</ul>
          </Caja>
        )}
        {ev.avisos.filter((a) => !a.startsWith("Ticket simplificado")).length > 0 && (
          <Caja tono="aviso">
            <ul className="list-disc space-y-0.5 pl-5">
              {ev.avisos.filter((a) => !a.startsWith("Ticket simplificado")).map((x) => <li key={x}>{x}</li>)}
            </ul>
          </Caja>
        )}
        {p.extra}
      </div>
    </Modal>
  );
}
