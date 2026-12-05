"use client";
import { Recurrencia } from "@/features/recurrencias/recurrencia";
import { SoloEscritura } from "@/components/solo-escritura";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Banknote, Copy, Download, FileMinus2, Mail, MessageCircle, ShieldCheck } from "lucide-react";
import { Badge, Button, Card, ErrorBox, Field, Modal, PageHeader, Spinner, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { cn, eur, fechaES } from "@/lib/utils";
import { totalesLineas, type Totales } from "./calculo";
import {
  abrirExterno, descargarBlob, enlaceMailto, enlaceWhatsApp, generarPdf, mensajeCompartir, nombrePdf, subirPdfYFirmar,
} from "./compartir";
import { cargarDocumentoCompleto, crearRectificativa, mensajeError, type DocumentoCompleto } from "./datos";
import dynamic from "next/dynamic";
// El editor solo hace falta en borradores: no se descarga al ver facturas emitidas.
const EditorDocumento = dynamic(() => import("./editor-documento").then((m) => m.EditorDocumento), { ssr: false });
import { ESTADO_TONO, conversionesPosibles, esFactura, estadoVisible, etiquetaEstado } from "./estados";
import { ModalCobro } from "./modal-cobro";
import { PanelFirma } from "./panel-firma";
import { TotalesCard } from "./totales-card";
import { PanelVerifactu } from "./verifactu-estado";
import { MEDIO_PAGO_LABEL, TIPO_LABEL, TIPO_OPERACION_LABEL, type Pago, type Tercero, type TipoDoc } from "./tipos";
import type { DatosExtraPdf } from "@/lib/pdf/documento-pdf";

type Relacionado = { id: string; tipo: TipoDoc; numero_completo: string | null; estado: string; documento_origen_id: string | null; rectifica_a_id: string | null };
type Accion = "pdf" | "email" | "whatsapp" | null;

const COLS_REL = "id,tipo,numero_completo,estado,documento_origen_id,rectifica_a_id";

/** Visor de un documento. Un borrador abre el editor; un documento emitido es de solo lectura con sus acciones. */
export function VisorDocumento({ id }: { id: string }) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const toast = useToast();
  const router = useRouter();

  const [completo, setCompleto] = React.useState<DocumentoCompleto | null>(null);
  const [cliente, setCliente] = React.useState<Tercero | null>(null);
  const [pagos, setPagos] = React.useState<Pago[]>([]);
  const [relacionados, setRelacionados] = React.useState<Relacionado[]>([]);
  const [cargando, setCargando] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorAccion, setErrorAccion] = React.useState<string | null>(null);
  const [accion, setAccion] = React.useState<Accion>(null);
  const [convirtiendo, setConvirtiendo] = React.useState<TipoDoc | null>(null);
  const [cobroAbierto, setCobroAbierto] = React.useState(false);
  const [rectAbierto, setRectAbierto] = React.useState(false);
  const [motivo, setMotivo] = React.useState("");
  const [creandoRect, setCreandoRect] = React.useState(false);

  const cargar = React.useCallback(async () => {
    try {
      const c = await cargarDocumentoCompleto(sb, id);
      if (!c) {
        setError("No se encuentra el documento o no tienes acceso a él.");
        setCompleto(null);
        return;
      }
      setError(null);
      setCompleto(c);
      if (!c.doc.emitido_at) return;
      const d = c.doc;
      const ids = [d.documento_origen_id, d.rectifica_a_id].filter((x): x is string => Boolean(x));
      const filtro = [...(ids.length ? [`id.in.(${ids.join(",")})`] : []), `documento_origen_id.eq.${d.id}`, `rectifica_a_id.eq.${d.id}`].join(",");
      const [t, p, r] = await Promise.all([
        d.tercero_id ? sb.from("terceros").select("*").eq("id", d.tercero_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        sb.from("pagos").select("*").eq("documento_id", d.id).order("fecha", { ascending: true }),
        sb.from("documentos").select(COLS_REL).or(filtro),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      setCliente((t.data as Tercero | null) ?? null);
      setPagos((p.data ?? []) as Pago[]);
      setRelacionados((r.data ?? []) as Relacionado[]);
    } catch (e) {
      setError(mensajeError(e));
    }
  }, [sb, id]);

  React.useEffect(() => {
    let vivo = true;
    setCargando(true);
    cargar().finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [cargar]);

  const totales: Totales | null = React.useMemo(() => {
    if (!completo) return null;
    const d = completo.doc;
    return {
      ...totalesLineas(completo.lineas),
      base: Number(d.base_imponible), iva: Number(d.cuota_iva), recargo: Number(d.recargo_eq),
      retencion: Number(d.retencion_irpf), total: Number(d.total),
    };
  }, [completo]);

  if (cargando && !completo) return <div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>;
  if (error || !completo || !totales) {
    return (
      <div className="grid gap-3">
        <ErrorBox message={error ?? "Documento no disponible"} />
        <div><Link href="/facturacion" className="glass-btn"><ArrowLeft className="h-4 w-4" />Volver a facturación</Link></div>
      </div>
    );
  }

  const { doc, lineas } = completo;

  // Borrador: se edita. Al emitir se recarga y pasa a solo lectura.
  if (!doc.emitido_at) {
    return <EditorDocumento key={doc.id} inicial={completo} onEmitido={() => void cargar()} />;
  }

  const estado = estadoVisible(doc);
  const factura = esFactura(doc.tipo);
  const cobrado = pagos.reduce((s, p) => s + Number(p.importe), 0);
  const pendiente = Math.max(0, Math.round((Number(doc.total) - cobrado) * 100) / 100);
  const puedeCobrar = factura && pendiente > 0 && doc.estado !== "anulada";
  const puedeRectificar = doc.tipo === "factura";
  const yaConvertidos = new Set(relacionados.filter((r) => r.documento_origen_id === doc.id && r.estado !== "anulada").map((r) => r.tipo));
  const origen = relacionados.find((r) => r.id === doc.documento_origen_id);
  const rectificada = relacionados.find((r) => r.id === doc.rectifica_a_id);
  const derivados = relacionados.filter((r) => r.documento_origen_id === doc.id || r.rectifica_a_id === doc.id);

  const extraPdf = async (): Promise<DatosExtraPdf> => {
    let rect: DatosExtraPdf["rectificada"] = null;
    if (doc.rectifica_a_id) {
      const { data } = await sb.from("documentos").select("numero_completo,fecha_emision").eq("id", doc.rectifica_a_id).maybeSingle();
      rect = (data as { numero_completo: string | null; fecha_emision: string | null } | null) ?? null;
    }
    return { rectificada: rect };
  };

  const descargar = async () => {
    setAccion("pdf");
    setErrorAccion(null);
    try {
      descargarBlob(await generarPdf(doc, lineas, empresa, await extraPdf()), nombrePdf(doc));
    } catch (e) {
      setErrorAccion(`No se pudo generar el PDF: ${mensajeError(e)}`);
    } finally {
      setAccion(null);
    }
  };

  /** Genera el PDF, lo sube a `pdfs/<empresa_id>/<doc>.pdf` y abre el correo o WhatsApp con un enlace firmado de 7 días. */
  const compartir = async (canal: "email" | "whatsapp") => {
    setAccion(canal);
    setErrorAccion(null);
    try {
      const blob = await generarPdf(doc, lineas, empresa, await extraPdf());
      const url = await subirPdfYFirmar(sb, empresa.id, doc.id, blob);
      const { asunto, cuerpo } = mensajeCompartir(doc, empresa, cliente, url);
      if (canal === "email") {
        if (!cliente?.email) {
          toast.error("El cliente no tiene email: añádelo en su ficha o escríbelo en tu programa de correo");
          window.location.href = enlaceMailto(null, asunto, cuerpo);
          return;
        }
        // 1) Envío directo desde la app (Resend/SMTP). 2) Sin proveedor (501) o si falla: el programa de correo.
        const r = await fetch("/api/compartir/email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ documento_id: doc.id, para: cliente.email, enlace: url }),
        }).catch(() => null);
        if (r?.ok) {
          toast.ok(`Enviado a ${cliente.email}`);
          return;
        }
        if (r && r.status !== 501) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          toast.error(j.error ?? "No se pudo enviar desde la app: se abre tu programa de correo");
        }
        window.location.href = enlaceMailto(cliente.email, asunto, cuerpo);
      } else {
        if (!cliente?.telefono) toast.error("El cliente no tiene teléfono: elige el contacto en WhatsApp");
        abrirExterno(enlaceWhatsApp(cliente?.telefono, `${asunto}\n\n${cuerpo}`));
      }
    } catch (e) {
      setErrorAccion(`No se pudo preparar el envío: ${mensajeError(e)}`);
    } finally {
      setAccion(null);
    }
  };

  const convertir = async (a: TipoDoc) => {
    setConvirtiendo(a);
    setErrorAccion(null);
    const { data, error: e } = await sb.rpc("convertir_documento", { p_origen: doc.id, p_tipo: a });
    setConvirtiendo(null);
    if (e) return setErrorAccion(mensajeError(e));
    toast.ok(`${TIPO_LABEL[a]} creado como borrador`);
    router.push(`/facturacion/${String(data)}`);
  };

  const rectificar = async () => {
    setCreandoRect(true);
    setErrorAccion(null);
    try {
      const nuevo = await crearRectificativa(sb, doc, lineas, motivo);
      toast.ok("Rectificativa creada como borrador");
      setRectAbierto(false);
      router.push(`/facturacion/${nuevo}`);
    } catch (e) {
      setRectAbierto(false);
      setErrorAccion(mensajeError(e));
    } finally {
      setCreandoRect(false);
    }
  };

  const titulo = `${TIPO_LABEL[doc.tipo]} ${doc.numero_completo ?? ""}`.trim();

  return (
    <div>
      <PageHeader
        title={titulo}
        subtitle={`${doc.receptor_nombre ?? cliente?.nombre ?? "Sin cliente"} · ${fechaES(doc.fecha_emision)}`}
        actions={
          <>
            <Link href={`/facturacion?tab=${doc.tipo}`} className="glass-btn-ghost"><ArrowLeft className="h-4 w-4" />Volver</Link>
            <Badge tone={ESTADO_TONO[estado]}>{etiquetaEstado(doc.tipo, estado)}</Badge>
          </>
        }
      />

      <Card className="mb-4 flex flex-wrap gap-2">
        <Button icon={<Download className="h-4 w-4" />} loading={accion === "pdf"} disabled={accion !== null} onClick={descargar}>Descargar PDF</Button>
        <Button icon={<Mail className="h-4 w-4" />} loading={accion === "email"} disabled={accion !== null} onClick={() => compartir("email")}>Enviar por email</Button>
        <Button icon={<MessageCircle className="h-4 w-4" />} loading={accion === "whatsapp"} disabled={accion !== null} onClick={() => compartir("whatsapp")}>WhatsApp</Button>
        <SoloEscritura>
        {puedeCobrar && <Button variant="primary" icon={<Banknote className="h-4 w-4" />} onClick={() => setCobroAbierto(true)}>Registrar cobro</Button>}
        {conversionesPosibles(doc.tipo).map((a) => (
          <Button
            key={a}
            variant={a === "factura" ? "primary" : "glass"}
            icon={<ArrowRight className="h-4 w-4" />}
            loading={convirtiendo === a}
            disabled={convirtiendo !== null || yaConvertidos.has(a)}
            title={yaConvertidos.has(a) ? `Ya se convirtió en ${TIPO_LABEL[a].toLowerCase()}` : undefined}
            onClick={() => convertir(a)}
          >
            Convertir en {TIPO_LABEL[a].toLowerCase()}
          </Button>
        ))}
        {puedeRectificar && <Button icon={<FileMinus2 className="h-4 w-4" />} onClick={() => { setMotivo(""); setRectAbierto(true); }}>Rectificar</Button>}
        {doc.tipo !== "rectificativa" && (
          <Link href={`/facturacion/nuevo?tipo=${doc.tipo}&desde=${doc.id}`} className="glass-btn"><Copy className="h-4 w-4" />Duplicar</Link>
        )}
        </SoloEscritura>
      </Card>
      {doc.tipo === "factura" && <Recurrencia tipo="factura" id={doc.id} fechaBase={doc.fecha_emision} enTarjeta />}
      <div className="mb-4"><ErrorBox message={errorAccion} /></div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-4">
          <Card className="grid gap-3 sm:grid-cols-2">
            <Dato k="Cliente" v={doc.receptor_nombre ?? cliente?.nombre} />
            <Dato k="NIF" v={doc.receptor_nif} />
            <Dato k="Dirección" v={doc.receptor_direccion} className="sm:col-span-2" />
            <Dato k="Fecha" v={fechaES(doc.fecha_emision)} />
            {(factura || doc.tipo === "presupuesto") && <Dato k={doc.tipo === "presupuesto" ? "Válido hasta" : "Vencimiento"} v={fechaES(doc.fecha_vencimiento)} />}
            {doc.tipo !== "albaran" && <Dato k="Forma de pago" v={doc.forma_pago} />}
            {doc.tipo !== "albaran" && <Dato k="IBAN de cobro" v={doc.iban_cobro} />}
            {doc.motivo_rectificacion && <Dato k="Motivo de la rectificación" v={doc.motivo_rectificacion} className="sm:col-span-2" />}
            {doc.notas && <Dato k="Notas" v={doc.notas} className="sm:col-span-2" />}
          </Card>

          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Concepto</th>
                    <th className="text-right">Cant.</th>
                    <th className="text-right">Precio</th>
                    <th className="text-right">Dto.</th>
                    <th className="text-right">IVA</th>
                    <th className="text-right">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.map((l) => (
                    <tr key={l.id}>
                      <td>{l.concepto}</td>
                      <td className="num text-right">{Number(l.cantidad).toLocaleString("es-ES")}</td>
                      <td className="num text-right">{eur(l.precio_unitario)}</td>
                      <td className="num text-right">{Number(l.descuento_pct) ? `${Number(l.descuento_pct).toLocaleString("es-ES")} %` : "—"}</td>
                      <td className="num text-right">{l.tipo_operacion !== "general" ? TIPO_OPERACION_LABEL[l.tipo_operacion] : l.exento ? "Exento" : `${Number(l.iva_pct)} %`}</td>
                      <td className="num text-right">{eur(l.base)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {doc.tipo === "presupuesto" && <PanelFirma doc={doc} onActualizado={cargar} />}

          {factura && (
            <Card className="grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Cobros</h3>
                <span className="text-sm text-muted-foreground">
                  Cobrado <strong className="num text-foreground">{eur(cobrado)}</strong> · pendiente <strong className={cn("num", pendiente > 0 ? "text-orange-200" : "text-green-300")}>{eur(pendiente)}</strong>
                </span>
              </div>
              {pagos.length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no hay cobros registrados.</p>
              ) : (
                <ul className="grid gap-1 text-sm">
                  {pagos.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2">
                      <span>{fechaES(p.fecha)} · {MEDIO_PAGO_LABEL[p.medio]}{p.notas ? ` · ${p.notas}` : ""}</span>
                      <span className="num">{eur(p.importe)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <aside className="grid content-start gap-4 lg:sticky lg:top-4">
          <TotalesCard totales={totales} nota="Calculados por la base de datos" />

          {(origen || rectificada || derivados.length > 0) && (
            <Card className="grid gap-2 text-sm">
              <h3 className="font-semibold">Documentos relacionados</h3>
              {[...(origen ? [{ r: origen, rol: "Origen" }] : []), ...(rectificada ? [{ r: rectificada, rol: "Rectifica a" }] : []), ...derivados.map((r) => ({ r, rol: r.rectifica_a_id === doc.id ? "Rectificada por" : "Convertido en" }))].map(({ r, rol }) => (
                <div key={`${rol}-${r.id}`} className="flex items-baseline justify-between gap-2">
                  <span className="text-muted-foreground">{rol}</span>
                  <Link href={`/facturacion/${r.id}`} className="num texto-acento hover:underline">{r.numero_completo ?? `${TIPO_LABEL[r.tipo]} (borrador)`}</Link>
                </div>
              ))}
            </Card>
          )}

          <PanelVerifactu
            documentoId={doc.id}
            empresaId={empresa.id}
            emitida={!!doc.numero_completo}
            esFactura={doc.tipo === "factura" || doc.tipo === "rectificativa"}
            onCambio={() => void cargar()}
          />

          {(doc.tipo === "factura" || doc.tipo === "rectificativa") && doc.hash_actual && (
            <Card className="grid gap-2 text-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-green-300" />Huella Veri*factu</h3>
              <Dato k="Registro nº" v={doc.cadena_seq !== null ? String(doc.cadena_seq) : null} />
              <Dato k="Fecha y hora del registro" v={doc.fecha_hora_registro ? new Date(doc.fecha_hora_registro).toLocaleString("es-ES") : null} />
              <div>
                <div className="text-muted-foreground">Hash SHA-256</div>
                <div className="num break-all">{doc.hash_actual}</div>
              </div>
            </Card>
          )}
        </aside>
      </div>

      <ModalCobro abierto={cobroAbierto} onCerrar={() => setCobroAbierto(false)} doc={doc} pendiente={pendiente} onRegistrado={cargar} />

      <Modal
        open={rectAbierto}
        onClose={() => !creandoRect && setRectAbierto(false)}
        title={`Rectificar ${doc.numero_completo ?? "factura"}`}
        footer={
          <>
            <Button variant="ghost" disabled={creandoRect} onClick={() => setRectAbierto(false)}>Cancelar</Button>
            <Button variant="primary" loading={creandoRect} disabled={!motivo.trim()} onClick={rectificar}>Crear rectificativa</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">
          Se crea un borrador de factura rectificativa vinculado a esta factura, con las líneas en negativo. Podrás ajustarlo antes de emitirlo.
        </p>
        <Field label="Motivo de la rectificación *">
          <Textarea rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </div>
  );
}

function Dato({ k, v, className }: { k: string; v: string | null | undefined; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs text-muted-foreground">{k}</div>
      <div className="whitespace-pre-line text-sm">{v || "—"}</div>
    </div>
  );
}
