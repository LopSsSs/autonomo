"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileCheck2, Info, Save } from "lucide-react";
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, hoyISO, sumarDias } from "@/lib/utils";
import { totalesForm, totalesLineas, type Totales } from "./calculo";
import {
  cargarDocumentoCompleto, guardarBorrador, lineaDesdeDb, lineaVacia, mensajeError,
  type CabeceraForm, type DocumentoCompleto,
} from "./datos";
import { LineasEditor } from "./lineas-editor";
import { SelectorCliente } from "./selector-cliente";
import { TotalesCard } from "./totales-card";
import {
  TIPO_LABEL, TIPOS_DOC,
  type Epigrafe, type IrpfPct, type LineaForm, type Producto, type Tercero, type TipoDoc,
} from "./tipos";

type Props = {
  /** Borrador existente. */
  inicial?: DocumentoCompleto;
  /** Documento nuevo. */
  tipoNuevo?: TipoDoc;
  /** Documento a copiar; en rectificativas, la factura rectificada. */
  desde?: string | null;
  clienteInicial?: string | null;
  /** Tras emitir (si no se indica, navega al visor del documento). */
  onEmitido?: (id: string) => void;
};

type Maestros = { clientes: Tercero[]; productos: Producto[]; epigrafes: Epigrafe[] };

function normalizarIrpf(v: number | null | undefined): IrpfPct {
  const n = Math.round(Number(v ?? 0));
  return ([0, 1, 2, 7, 15].includes(n) ? n : 0) as IrpfPct;
}
const TITULO_NUEVO: Record<TipoDoc, string> = {
  presupuesto: "Nuevo presupuesto",
  albaran: "Nuevo albarán",
  factura: "Nueva factura",
  rectificativa: "Nueva factura rectificativa",
};
const BOTON_EMITIR: Record<TipoDoc, string> = {
  presupuesto: "Emitir presupuesto",
  albaran: "Emitir albarán",
  factura: "Emitir factura",
  rectificativa: "Emitir rectificativa",
};

/** El asesor solo lee: en vez del formulario ve un aviso (la BD rechazaría igualmente cualquier escritura). */
export function EditorDocumento(props: Props) {
  const { rol } = useEmpresa();
  if (rol === "asesor") {
    return (
      <Card>
        <p className="text-sm">Tu acceso es de <strong>asesor</strong>: puedes consultar y exportar, pero no crear ni modificar documentos.</p>
      </Card>
    );
  }
  return <EditorDocumentoFormulario {...props} />;
}

function EditorDocumentoFormulario({ inicial, tipoNuevo = "factura", desde = null, clienteInicial = null, onEmitido }: Props) {
  const { empresa } = useEmpresa();
  const sb = useSupabase();
  const toast = useToast();
  const router = useRouter();

  const tipo: TipoDoc = inicial?.doc.tipo ?? (TIPOS_DOC.includes(tipoNuevo) ? tipoNuevo : "factura");

  const [listo, setListo] = React.useState(false);
  const [errorCarga, setErrorCarga] = React.useState<string | null>(null);
  const [maestros, setMaestros] = React.useState<Maestros>({ clientes: [], productos: [], epigrafes: [] });
  const [docId, setDocId] = React.useState<string | null>(inicial?.doc.id ?? null);
  const [cab, setCab] = React.useState<CabeceraForm>({
    tipo, tercero_id: null, proyecto_id: null, fecha_emision: hoyISO(), fecha_vencimiento: "",
    forma_pago: "Transferencia bancaria", iban_cobro: empresa.iban ?? "", notas: "",
    documento_origen_id: null, rectifica_a_id: null, motivo_rectificacion: "",
    es_simplificada: false, tipo_rectificativa: "I",
  });
  const [lineas, setLineas] = React.useState<LineaForm[]>([]);
  const [aplicarRet, setAplicarRet] = React.useState(false);
  const [epigrafeDefecto, setEpigrafeDefecto] = React.useState<string | null>(null);
  const [retMap, setRetMap] = React.useState<Record<string, number>>({});
  const [bd, setBd] = React.useState<DocumentoCompleto | null>(inicial ?? null);
  const [sucio, setSucio] = React.useState(false);
  const [aviso, setAviso] = React.useState<{ texto: string; href?: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);
  const [emitiendo, setEmitiendo] = React.useState(false);
  const [confirmar, setConfirmar] = React.useState(false);

  const esNuevo = React.useRef(!inicial);
  const sucioRef = React.useRef(false);
  const retTocada = React.useRef(Boolean(inicial));
  const formaTocada = React.useRef(Boolean(inicial));
  const venceAuto = React.useRef(!inicial && (tipo === "factura" || tipo === "presupuesto"));

  const marcar = React.useCallback(() => {
    sucioRef.current = true;
    setSucio(true);
  }, []);

  const cliente = maestros.clientes.find((c) => c.id === cab.tercero_id) ?? null;
  const clienteRecargo = cliente?.recargo_equivalencia ?? false;
  const esSociedad = empresa.regimen === "sociedad";

  /* ---------- Carga de maestros e inicialización ---------- */
  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [c, p, e] = await Promise.all([
          sb.from("terceros").select("*").in("tipo", ["cliente", "ambos"]).eq("activo", true).order("nombre", { ascending: true }),
          sb.from("productos_servicios").select("id,referencia,descripcion,precio,iva_pct,exento,es_servicio,epigrafe_id").eq("activo", true).order("descripcion", { ascending: true }).limit(1000),
          sb.from("epigrafes_iae").select("id,codigo,descripcion,tipo,retencion_pct,fecha_baja").eq("activo", true).is("fecha_baja", null).order("codigo", { ascending: true }),
        ]);
        if (c.error) throw c.error;
        if (p.error) throw p.error;
        if (e.error) throw e.error;
        const clientes = (c.data ?? []) as Tercero[];
        const productos = (p.data ?? []) as Producto[];
        const epigrafes = (e.data ?? []) as Epigrafe[];

        // Un borrador puede apuntar a un tercero que ya no figura como cliente activo.
        const idCliente = inicial?.doc.tercero_id ?? null;
        if (idCliente && !clientes.some((x) => x.id === idCliente)) {
          const { data: t } = await sb.from("terceros").select("*").eq("id", idCliente).maybeSingle();
          if (t) clientes.push(t as Tercero);
        }
        if (!vivo) return;
        setMaestros({ clientes, productos, epigrafes });

        const epiBase = epigrafes[0]?.id ?? null;
        if (inicial) {
          const d = inicial.doc;
          const ls = inicial.lineas.map((l) => lineaDesdeDb(l));
          setCab({
            tipo: d.tipo, tercero_id: d.tercero_id, proyecto_id: d.proyecto_id, fecha_emision: d.fecha_emision ?? hoyISO(),
            fecha_vencimiento: d.fecha_vencimiento ?? "", forma_pago: d.forma_pago ?? "", iban_cobro: d.iban_cobro ?? "",
            notas: d.notas ?? "", documento_origen_id: d.documento_origen_id, rectifica_a_id: d.rectifica_a_id,
            motivo_rectificacion: d.motivo_rectificacion ?? "",
            es_simplificada: d.es_simplificada === true, tipo_rectificativa: d.tipo_rectificativa === "S" ? "S" : "I",
          });
          setLineas(ls);
          setAplicarRet(ls.some((l) => l.irpf > 0));
          setEpigrafeDefecto(inicial.lineas.find((l) => l.epigrafe_id)?.epigrafe_id ?? epiBase);
          if (d.rectifica_a_id) {
            const { data: o } = await sb.from("documentos").select("numero_completo").eq("id", d.rectifica_a_id).maybeSingle();
            if (vivo && o) setAviso({ texto: `Rectifica la factura ${(o as { numero_completo: string | null }).numero_completo ?? ""}`, href: `/facturacion/${d.rectifica_a_id}` });
          }
        } else if (desde) {
          const origen = await cargarDocumentoCompleto(sb, desde);
          if (!origen) throw new Error("No se encuentra el documento de origen");
          if (tipo === "rectificativa" && !(origen.doc.tipo === "factura" && origen.doc.emitido_at)) {
            throw new Error("Solo se rectifican facturas ya emitidas");
          }
          const rect = tipo === "rectificativa";
          const ls = origen.lineas.map((l) => lineaDesdeDb(l, { copiar: true, negar: rect }));
          setCab((x) => ({
            ...x,
            tercero_id: origen.doc.tercero_id,
            proyecto_id: origen.doc.proyecto_id,
            forma_pago: origen.doc.forma_pago ?? x.forma_pago,
            iban_cobro: origen.doc.iban_cobro ?? x.iban_cobro,
            notas: rect ? "" : origen.doc.notas ?? "",
            rectifica_a_id: rect ? origen.doc.id : null,
          }));
          setLineas(ls);
          setAplicarRet(ls.some((l) => l.irpf > 0));
          setEpigrafeDefecto(origen.lineas.find((l) => l.epigrafe_id)?.epigrafe_id ?? epiBase);
          retTocada.current = true;
          setAviso({
            texto: rect
              ? `Rectifica la factura ${origen.doc.numero_completo ?? ""}: las líneas se han copiado en negativo. Indica el motivo.`
              : `Copia de ${TIPO_LABEL[origen.doc.tipo].toLowerCase()} ${origen.doc.numero_completo ?? ""}`,
            href: `/facturacion/${origen.doc.id}`,
          });
        } else {
          const cli = clienteInicial ? clientes.find((x) => x.id === clienteInicial) ?? null : null;
          const ret = !esSociedad && Boolean(cli?.nif);
          setAplicarRet(ret);
          setEpigrafeDefecto(epiBase);
          setCab((x) => ({
            ...x,
            tercero_id: cli?.id ?? null,
            fecha_vencimiento: venceAuto.current ? sumarDias(x.fecha_emision, cli?.condiciones_pago_dias ?? 30) : "",
            forma_pago: cli?.forma_pago || x.forma_pago,
          }));
          setLineas([lineaVacia({ epigrafe_id: epiBase, recargo: cli?.recargo_equivalencia ?? false })]);
        }
        setListo(true);
      } catch (err) {
        if (vivo) setErrorCarga(mensajeError(err));
      }
    })();
    return () => {
      vivo = false;
    };
    // Solo al montar: el estado del formulario no debe reiniciarse al cambiar las props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Retención sugerida por epígrafe (rpc retencion_sugerida) ---------- */
  const epigrafes = maestros.epigrafes;
  React.useEffect(() => {
    if (!listo || epigrafes.length === 0) return;
    let vivo = true;
    (async () => {
      const res = await Promise.all(
        epigrafes.map(async (ep) => {
          const { data } = await sb.rpc("retencion_sugerida", { p_empresa: empresa.id, p_epigrafe: ep.id, p_fecha: cab.fecha_emision || hoyISO() });
          return [ep.id, Number(data ?? ep.retencion_pct)] as const;
        }),
      );
      if (vivo) setRetMap(Object.fromEntries(res));
    })();
    return () => {
      vivo = false;
    };
  }, [listo, epigrafes, cab.fecha_emision, empresa.id, sb]);

  const retencionCon = React.useCallback(
    (aplicar: boolean, epi: string | null): IrpfPct => {
      if (!aplicar || esSociedad) return 0;
      if (epi && retMap[epi] !== undefined) return normalizarIrpf(retMap[epi]);
      const ep = epi ? epigrafes.find((x) => x.id === epi) : undefined;
      return normalizarIrpf(ep ? ep.retencion_pct : empresa.irpf_defecto);
    },
    [retMap, epigrafes, empresa.irpf_defecto, esSociedad],
  );

  // En documentos nuevos y sin tocar, la retención se ajusta cuando llegan los porcentajes del epígrafe.
  React.useEffect(() => {
    if (!listo || !esNuevo.current || retTocada.current || sucioRef.current) return;
    setLineas((ls) => ls.map((l) => ({ ...l, irpf: retencionCon(aplicarRet, l.epigrafe_id) })));
  }, [retMap, listo, aplicarRet, retencionCon]);

  /* ---------- Manejadores ---------- */
  const cambiarCab = (parche: Partial<CabeceraForm>) => {
    setCab((x) => ({ ...x, ...parche }));
    marcar();
  };
  const cambiarLineas = (ls: LineaForm[]) => {
    setLineas(ls);
    marcar();
  };

  const elegirCliente = (c: Tercero | null) => {
    marcar();
    setCab((x) => {
      const n: CabeceraForm = { ...x, tercero_id: c?.id ?? null };
      if (c) {
        if (c.forma_pago && !formaTocada.current) n.forma_pago = c.forma_pago;
        if (venceAuto.current) n.fecha_vencimiento = sumarDias(x.fecha_emision, c.condiciones_pago_dias);
      }
      return n;
    });
    const rec = c?.recargo_equivalencia ?? false;
    let ret = aplicarRet;
    if (!retTocada.current) {
      ret = !esSociedad && Boolean(c?.nif);
      setAplicarRet(ret);
    }
    setLineas((ls) => ls.map((l) => ({ ...l, recargo: rec, irpf: retTocada.current ? l.irpf : retencionCon(ret, l.epigrafe_id) })));
  };

  const cambiarFecha = (v: string) => {
    setCab((x) => ({
      ...x,
      fecha_emision: v,
      fecha_vencimiento: venceAuto.current && v ? sumarDias(v, cliente?.condiciones_pago_dias ?? 30) : x.fecha_vencimiento,
    }));
    marcar();
  };

  const alternarRetencion = (v: boolean) => {
    retTocada.current = true;
    setAplicarRet(v);
    setLineas((ls) => ls.map((l) => ({ ...l, irpf: retencionCon(v, l.epigrafe_id) })));
    marcar();
  };

  const validar = (paraEmitir: boolean): string | null => {
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i];
      if (!l.concepto.trim()) return `La línea ${i + 1} no tiene concepto`;
      const d = Number(String(l.descuento || "0").replace(",", "."));
      if (!Number.isFinite(d) || d < 0 || d > 100) return `El descuento de la línea ${i + 1} debe estar entre 0 y 100`;
    }
    if (tipo === "rectificativa" && !cab.motivo_rectificacion.trim()) return "El motivo de la rectificación es obligatorio";
    if (paraEmitir) {
      if (!cab.tercero_id && !(tipo === "factura" && cab.es_simplificada)) return "Selecciona el cliente antes de emitir";
      if (tipo === "factura" && cab.es_simplificada && preview.total + preview.retencion > 3000) return "Una factura simplificada no puede superar 3.000 € IVA incluido: emite una factura completa";
      if (lineas.length === 0) return "No se puede emitir un documento sin líneas";
      if (!cab.fecha_emision) return "Indica la fecha del documento";
    }
    return null;
  };

  const recargarDesdeBd = async (id: string) => {
    const completo = await cargarDocumentoCompleto(sb, id);
    if (!completo) return;
    setBd(completo);
    setLineas(completo.lineas.map((l) => lineaDesdeDb(l)));
    sucioRef.current = false;
    setSucio(false);
  };

  const guardar = async () => {
    const err = validar(false);
    if (err) return setError(err);
    setGuardando(true);
    setError(null);
    try {
      const id = await guardarBorrador(sb, empresa.id, docId, cab, lineas, clienteRecargo);
      toast.ok("Borrador guardado");
      if (!docId) {
        router.replace(`/facturacion/${id}`);
        return;
      }
      await recargarDesdeBd(id);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const emitir = async () => {
    const err = validar(true);
    if (err) {
      setConfirmar(false);
      return setError(err);
    }
    setEmitiendo(true);
    setError(null);
    try {
      const id = await guardarBorrador(sb, empresa.id, docId, cab, lineas, clienteRecargo);
      setDocId(id); // si la emisión falla, el borrador ya existe: no se duplica al reintentar
      const { error: e } = await sb.rpc("emitir_documento", { p_doc: id });
      if (e) {
        await recargarDesdeBd(id).catch(() => undefined);
        throw e;
      }
      toast.ok(`${TIPO_LABEL[tipo]} emitido correctamente`);
      // Remisión inmediata a la AEAT (si la empresa está en VERI*FACTU). Si falla, la cola lo reintenta cada minuto.
      void fetch("/api/verifactu/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresa_id: empresa.id }),
      }).catch(() => undefined);
      setConfirmar(false);
      if (onEmitido) onEmitido(id);
      else router.replace(`/facturacion/${id}`);
    } catch (e) {
      setConfirmar(false);
      setError(mensajeError(e));
    } finally {
      setEmitiendo(false);
    }
  };

  /* ---------- Totales ---------- */
  const preview: Totales = React.useMemo(() => totalesForm(lineas), [lineas]);
  const totalesBd: Totales | null = React.useMemo(() => {
    if (!bd) return null;
    const t = totalesLineas(bd.lineas);
    return {
      ...t,
      base: Number(bd.doc.base_imponible), iva: Number(bd.doc.cuota_iva), recargo: Number(bd.doc.recargo_eq),
      retencion: Number(bd.doc.retencion_irpf), total: Number(bd.doc.total),
    };
  }, [bd]);
  const usarBd = !sucio && totalesBd !== null;

  if (errorCarga) {
    return (
      <div className="grid gap-3">
        <ErrorBox message={errorCarga} />
        <div><Link href="/facturacion"><Button icon={<ArrowLeft className="h-4 w-4" />}>Volver a facturación</Button></Link></div>
      </div>
    );
  }
  if (!listo) {
    return <div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>;
  }

  const etiquetaVence = tipo === "presupuesto" ? "Válido hasta" : "Vencimiento";
  const muestraVence = tipo === "factura" || tipo === "presupuesto";
  const titulo = docId ? `${TIPO_LABEL[tipo]}` : TITULO_NUEVO[tipo];

  return (
    <div>
      <PageHeader
        title={titulo}
        subtitle={docId ? "Borrador sin numerar: el número legal se asigna al emitir" : "Se guardará como borrador; el número legal se asigna al emitir"}
        actions={
          <>
            <Link href={`/facturacion?tab=${tipo}`}><Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />}>Volver</Button></Link>
            <Button icon={<Save className="h-4 w-4" />} loading={guardando} disabled={emitiendo} onClick={guardar}>Guardar borrador</Button>
            <Button variant="primary" icon={<FileCheck2 className="h-4 w-4" />} disabled={guardando || emitiendo} onClick={() => setConfirmar(true)}>{BOTON_EMITIR[tipo]}</Button>
          </>
        }
      />

      {aviso && (
        <Card className="mb-4 flex items-start gap-3 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" />
          <span>
            {aviso.texto}
            {aviso.href && <> · <Link href={aviso.href} className="texto-acento underline">ver documento</Link></>}
          </span>
        </Card>
      )}
      <div className="mb-4"><ErrorBox message={error} /></div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-4">
          <Card className="grid gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Cliente y fechas</h2>
              <Badge tone="neutral">Borrador</Badge>
            </div>
            <Field label={tipo === "factura" && cab.es_simplificada ? "Cliente (opcional en simplificada)" : "Cliente *"}>
              <SelectorCliente
                clientes={maestros.clientes}
                valor={cab.tercero_id}
                onElegir={elegirCliente}
                onCreado={(c) => setMaestros((m) => ({ ...m, clientes: [...m.clientes, c].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")) }))}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Fecha">
                <Input type="date" value={cab.fecha_emision} onChange={(e) => cambiarFecha(e.target.value)} />
              </Field>
              {muestraVence && (
                <Field label={etiquetaVence}>
                  <Input
                    type="date"
                    value={cab.fecha_vencimiento}
                    onChange={(e) => {
                      venceAuto.current = false;
                      cambiarCab({ fecha_vencimiento: e.target.value });
                    }}
                  />
                </Field>
              )}
            </div>
            {tipo === "factura" && (
              <div className="grid gap-1">
                <label className="flex items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-orange-500" checked={cab.es_simplificada} onChange={(e) => cambiarCab({ es_simplificada: e.target.checked })} />
                  <span>Factura simplificada (ticket, sin datos obligatorios del cliente)</span>
                </label>
                {cab.es_simplificada && preview.total + preview.retencion > 400 && (
                  <p role="status" className="pl-7 text-xs text-amber-300">
                    {preview.total + preview.retencion > 3000
                      ? "Supera 3.000 € IVA incluido: no se puede emitir como simplificada. Emite una factura completa."
                      : "Supera 400 € IVA incluido: solo se admite en las actividades del art. 4.1 del RD 1619/2012 (hasta 3.000 €). Si no es tu caso, emite una factura completa."}
                  </p>
                )}
              </div>
            )}
            {tipo === "rectificativa" && (
              <Field label="Tipo de rectificación" hint="Por diferencias: la rectificativa recoge solo la variación. Por sustitución: reemplaza por completo a la factura original.">
                <Select value={cab.tipo_rectificativa} onChange={(e) => cambiarCab({ tipo_rectificativa: e.target.value === "S" ? "S" : "I" })}>
                  <option value="I">Por diferencias</option>
                  <option value="S">Por sustitución</option>
                </Select>
                {cab.tipo_rectificativa === "S" && (
                  <p role="status" className="mt-1 text-xs text-amber-300">
                    Por sustitución, las líneas deben recoger los importes finales correctos (en positivo), no la anulación en negativo: revisa las líneas copiadas.
                  </p>
                )}
              </Field>
            )}
            {tipo === "rectificativa" && (
              <Field label="Motivo de la rectificación *" hint="Obligatorio: aparece en la factura (p. ej. error en el importe, devolución, descuento posterior).">
                <Textarea rows={2} value={cab.motivo_rectificacion} onChange={(e) => cambiarCab({ motivo_rectificacion: e.target.value })} />
              </Field>
            )}
          </Card>

          <section aria-label="Líneas del documento" className="grid gap-2">
            <h2 className="px-1 text-sm font-semibold">Líneas</h2>
            <LineasEditor
              lineas={lineas}
              onCambio={cambiarLineas}
              productos={maestros.productos}
              epigrafes={epigrafes}
              clienteRecargo={clienteRecargo}
              epigrafeDefecto={epigrafeDefecto}
              retencionPara={(epi) => retencionCon(aplicarRet, epi)}
            />
          </section>

          {tipo !== "albaran" && (
            <Card className="grid gap-3 sm:grid-cols-2">
              <Field label="Forma de pago">
                <Input
                  value={cab.forma_pago}
                  onChange={(e) => {
                    formaTocada.current = true;
                    cambiarCab({ forma_pago: e.target.value });
                  }}
                  placeholder="Transferencia bancaria"
                />
              </Field>
              <Field label="IBAN de cobro" hint="Por defecto el de tu empresa">
                <Input value={cab.iban_cobro} onChange={(e) => cambiarCab({ iban_cobro: e.target.value })} placeholder="ES00 0000 0000 0000 0000 0000" autoCapitalize="characters" />
              </Field>
            </Card>
          )}

          <Card>
            <Field label="Notas (visibles en el documento)">
              <Textarea rows={3} value={cab.notas} onChange={(e) => cambiarCab({ notas: e.target.value })} />
            </Field>
          </Card>
        </div>

        <aside className="grid content-start gap-4 lg:sticky lg:top-4">
          {usarBd && totalesBd ? (
            <TotalesCard totales={totalesBd} titulo="Totales guardados" nota="Calculados por la base de datos" />
          ) : (
            <TotalesCard totales={preview} titulo="Totales" nota={docId ? "Vista previa: guarda para confirmar" : "Vista previa"} />
          )}

          {!esSociedad && (
            <Card className="grid gap-3">
              <h3 className="text-sm font-semibold">Retención de IRPF</h3>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-orange-500" checked={aplicarRet} onChange={(e) => alternarRetencion(e.target.checked)} />
                <span>El cliente es empresario o profesional: aplicar retención</span>
              </label>
              <p className="text-xs text-muted-foreground">
                El porcentaje sale del epígrafe IAE de cada línea (15 %, 7 % los primeros años de actividad, 1–2 % agrícola, 0 % empresarial) y puedes ajustarlo por línea.
              </p>
              {epigrafes.length > 0 && (
                <Field label="Epígrafe IAE por defecto (líneas nuevas)">
                  <Select value={epigrafeDefecto ?? ""} onChange={(e) => setEpigrafeDefecto(e.target.value || null)}>
                    <option value="">Sin epígrafe</option>
                    {epigrafes.map((ep) => <option key={ep.id} value={ep.id}>{ep.codigo} · {ep.descripcion}</option>)}
                  </Select>
                </Field>
              )}
            </Card>
          )}
        </aside>
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button icon={<Save className="h-4 w-4" />} loading={guardando} disabled={emitiendo} onClick={guardar}>Guardar borrador</Button>
        <Button variant="primary" icon={<FileCheck2 className="h-4 w-4" />} disabled={guardando || emitiendo} onClick={() => setConfirmar(true)}>{BOTON_EMITIR[tipo]}</Button>
      </div>

      <Modal
        open={confirmar}
        onClose={() => !emitiendo && setConfirmar(false)}
        title={`${BOTON_EMITIR[tipo]}`}
        footer={
          <>
            <Button variant="ghost" disabled={emitiendo} onClick={() => setConfirmar(false)}>Revisar de nuevo</Button>
            <Button variant="primary" loading={emitiendo} onClick={emitir}>Emitir y numerar</Button>
          </>
        }
      >
        <div className="grid gap-3 text-sm">
          <p>
            Se asignará el número legal correlativo{tipo === "factura" || tipo === "rectificativa" ? " y la huella encadenada Veri*factu (SHA-256)" : ""}. Total del documento: <strong className="num">{eur(usarBd && totalesBd ? totalesBd.total : preview.total)}</strong>.
          </p>
          <p className="rounded-2xl border border-orange-400/30 bg-orange-500/10 px-4 py-3">
            Una vez emitido queda <strong>inalterable</strong> y no se puede borrar
            {tipo === "factura" || tipo === "rectificativa" ? ": si hay un error, deberás corregirlo con una factura rectificativa." : "."}
          </p>
        </div>
      </Modal>
    </div>
  );
}
