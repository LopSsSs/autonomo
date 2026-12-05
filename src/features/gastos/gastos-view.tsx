"use client";
import { SoloEscritura } from "@/components/solo-escritura";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { Paperclip, Plus, Receipt, Search } from "lucide-react";
import { Badge, Button, EmptyState, ErrorBox, Field, Input, PageHeader, Panel, Select, Spinner, Stat, Tabs, type Tone } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { mensajeError } from "@/lib/offline/queue";
import { invalidarVistas } from "@/lib/cache-vistas";
import { useDebounce, useVista } from "@/lib/use-vista";
import {
  CATEGORIAS_GASTO, ETIQUETA_CATEGORIA, ETIQUETA_TIPO_DOC, TIPOS_DOCUMENTO,
  type BorradorGasto, type CategoriaGasto, type MetodoPago, type TipoDocumento, type TipoRetencion,
} from "@/lib/scanner/tipos";
import { eur, fechaES, hoyISO } from "@/lib/utils";
import { ColaPendiente } from "./cola-pendiente";
import { ExpenseScannerButton } from "./expense-scanner-button";
import { borradorVacio, ETIQUETA_PERIODO, rangoPeriodo, totalesLista, type PresetPeriodo } from "./reglas";
// Los modales solo se descargan al abrirse.
const EditarGasto = dynamic(() => import("./editar-gasto").then((m) => m.EditarGasto), { ssr: false });
const RevisionGasto = dynamic(() => import("./revision-gasto").then((m) => m.RevisionGasto), { ssr: false });
import { useColaOffline } from "./use-cola-offline";

const COLUMNAS =
  "id,fecha,proveedor_nombre,proveedor_nif,numero_factura,concepto,base_imponible,cuota_iva,recargo_eq,retencion_irpf,total,categoria,deducible_pct,archivo_path,validado,tipo_documento,metodo_pago,iva_deducible,afecto_actividad,tipo_retencion,es_bien_inversion";

interface FilaListado {
  id: string;
  fecha: string;
  proveedor_nombre: string | null;
  proveedor_nif: string | null;
  numero_factura: string | null;
  concepto: string | null;
  base_imponible: number | string;
  cuota_iva: number | string;
  recargo_eq: number | string;
  retencion_irpf: number | string;
  total: number | string;
  categoria: CategoriaGasto;
  deducible_pct: number | string;
  archivo_path: string | null;
  validado: boolean;
  tipo_documento: TipoDocumento;
  metodo_pago: MetodoPago;
  iva_deducible: boolean;
  afecto_actividad: boolean;
  tipo_retencion: TipoRetencion;
  es_bien_inversion: boolean;
}

type FiltroValidacion = "todos" | "validados" | "pendientes";

function insignias(f: FilaListado): { tono: Tone; texto: string }[] {
  const r: { tono: Tone; texto: string }[] = [];
  if (f.tipo_documento === "ticket_simplificado") r.push({ tono: "warn", texto: "Ticket · IVA no deducible" });
  else if (f.tipo_documento === "otro") r.push({ tono: "neutral", texto: "Otro documento" });
  if (f.metodo_pago === "efectivo") r.push({ tono: "info", texto: "Efectivo" });
  if (f.es_bien_inversion) r.push({ tono: "info", texto: "Bien de inversión" });
  if (f.tipo_retencion === "profesional" || f.tipo_retencion === "trabajo") r.push({ tono: "neutral", texto: "Retención · mod. 111" });
  if (f.tipo_retencion === "alquiler") r.push({ tono: "neutral", texto: "Retención · mod. 115" });
  if (!f.afecto_actividad) r.push({ tono: "neutral", texto: "No afecto" });
  else if (Number(f.deducible_pct) < 100) r.push({ tono: "neutral", texto: `${Number(f.deducible_pct)} % deducible` });
  r.push(f.validado ? { tono: "ok", texto: "Validado" } : { tono: "warn", texto: "Sin validar" });
  return r;
}

/** Lista vacía estable (una nueva en cada render invalidaría los useMemo). */
const VACIO: never[] = [];

export default function GastosView() {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const router = useRouter();
  const params = useSearchParams();
  const escanearInicial = params.get("escanear") === "1";

  const [periodo, setPeriodo] = React.useState<PresetPeriodo>("trimestre");
  const [desde, setDesde] = React.useState("");
  const [hasta, setHasta] = React.useState("");
  const [categoria, setCategoria] = React.useState<CategoriaGasto | "todas">("todas");
  const [validacion, setValidacion] = React.useState<FiltroValidacion>("todos");
  const [tipoDoc, setTipoDoc] = React.useState<TipoDocumento | "todos">("todos");
  const [busqueda, setBusqueda] = React.useState("");

  const [editarId, setEditarId] = React.useState<string | null>(null);
  const [manual, setManual] = React.useState<BorradorGasto | null>(null);

  const rango = React.useMemo(
    () => (periodo === "personalizado" ? { desde: desde || null, hasta: hasta || null } : rangoPeriodo(periodo, new Date())),
    [periodo, desde, hasta],
  );

  // Caché SWR por empresa + filtros: volver a la pestaña pinta al instante y filtros repetidos no relanzan la consulta.
  const filtros = { desde: rango.desde, hasta: rango.hasta, categoria, validacion, tipoDoc };
  const { datos, error, recargar } = useVista<FilaListado[]>("gastos", filtros, async () => {
    let q = sb.from("gastos").select(COLUMNAS).eq("empresa_id", empresa.id)
      .order("fecha", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
    if (rango.desde) q = q.gte("fecha", rango.desde);
    if (rango.hasta) q = q.lte("fecha", rango.hasta);
    if (categoria !== "todas") q = q.eq("categoria", categoria);
    if (validacion !== "todos") q = q.eq("validado", validacion === "validados");
    if (tipoDoc !== "todos") q = q.eq("tipo_documento", tipoDoc);
    const { data, error: e } = await q;
    if (e) throw new Error(mensajeError(e));
    return (data as FilaListado[] | null) ?? [];
  });
  const filas = datos ?? (error ? VACIO : null);
  // Tras guardar, editar o sincronizar un gasto: también cambian el panel y los modelos fiscales.
  const cargar = React.useCallback(async () => {
    invalidarVistas("panel", "fiscal");
    await recargar();
  }, [recargar]);
  const busquedaLenta = useDebounce(busqueda, 200);

  // Tras abrir el escáner con ?escanear=1 se limpia la URL para que un refresco no lo reabra.
  React.useEffect(() => {
    if (escanearInicial) router.replace("/gastos", { scroll: false });
  }, [escanearInicial, router]);

  const cola = useColaOffline(empresa.id, cargar);

  const visibles = React.useMemo(() => {
    const t = busquedaLenta.trim().toLowerCase();
    if (!filas) return [];
    if (!t) return filas;
    return filas.filter((f) =>
      [f.proveedor_nombre, f.proveedor_nif, f.numero_factura, f.concepto].some((x) => x?.toLowerCase().includes(t)),
    );
  }, [filas, busquedaLenta]);
  const tot = React.useMemo(() => totalesLista(visibles), [visibles]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Gastos"
        subtitle="Escanea tickets y facturas, revisa los datos y deja el IVA soportado listo para tus modelos."
        actions={
          <>
            <ColaPendiente empresaId={empresa.id} pendientes={cola.pendientes} sincronizando={cola.sincronizando} onSincronizar={cola.sincronizar} />
            <SoloEscritura>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setManual(borradorVacio(hoyISO()))}>Alta manual</Button>
            <ExpenseScannerButton abrirAlMontar={escanearInicial} onGuardado={() => void cargar()} />
            </SoloEscritura>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Total gastos"
          value={eur(tot.total)}
          hint={`${tot.cantidad} ${tot.cantidad === 1 ? "gasto" : "gastos"}${tot.sinValidar ? ` · ${tot.sinValidar} sin validar` : ""}`}
          icon={<Receipt className="h-4 w-4" />}
        />
        <Stat label="Base imponible" value={eur(tot.base)} hint={`IVA total ${eur(tot.cuota)}`} />
        <Stat label="IVA soportado deducible" value={eur(tot.ivaSoportado)} hint="Sin tickets simplificados" tone="acento" />
        <Stat label="Gasto deducible" value={eur(tot.deducible)} hint="Base × % deducible (afectos)" />
      </div>

      <Panel className="space-y-3 !p-4">
        <Tabs
          value={periodo}
          onChange={setPeriodo}
          items={(Object.keys(ETIQUETA_PERIODO) as PresetPeriodo[]).map((id) => ({ id, label: ETIQUETA_PERIODO[id] }))}
        />
        {periodo === "personalizado" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Desde"><Input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} /></Field>
            <Field label="Hasta"><Input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} /></Field>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Categoría">
            <Select value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaGasto | "todas")}>
              <option value="todas">Todas</option>
              {CATEGORIAS_GASTO.map((c) => <option key={c} value={c}>{ETIQUETA_CATEGORIA[c]}</option>)}
            </Select>
          </Field>
          <Field label="Validación">
            <Select value={validacion} onChange={(e) => setValidacion(e.target.value as FiltroValidacion)}>
              <option value="todos">Todos</option>
              <option value="validados">Validados</option>
              <option value="pendientes">Sin validar</option>
            </Select>
          </Field>
          <Field label="Tipo de documento">
            <Select value={tipoDoc} onChange={(e) => setTipoDoc(e.target.value as TipoDocumento | "todos")}>
              <option value="todos">Todos</option>
              {TIPOS_DOCUMENTO.map((t) => <option key={t} value={t}>{ETIQUETA_TIPO_DOC[t]}</option>)}
            </Select>
          </Field>
          <Field label="Buscar">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="!pl-10" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Proveedor, NIF, nº…" />
            </div>
          </Field>
        </div>
      </Panel>

      <ErrorBox message={error} />

      {filas === null ? (
        <div className="grid place-items-center py-12"><Spinner className="h-7 w-7" /></div>
      ) : visibles.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Receipt className="h-8 w-8" />}
            title={filas.length === 0 ? "Aún no hay gastos en este periodo" : "Ningún gasto coincide con la búsqueda"}
            text="Haz una foto a un ticket o sube una factura en PDF: se lee solo y solo tienes que revisarlo."
            action={<ExpenseScannerButton etiqueta="Escanear el primero" onGuardado={() => void cargar()} />}
          />
        </Panel>
      ) : (
        <ul className="space-y-2.5" aria-label="Listado de gastos">
          {visibles.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => setEditarId(f.id)}
                className="glass-card block w-full text-left transition hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{f.proveedor_nombre || f.concepto || "Gasto sin proveedor"}</span>
                      {f.archivo_path && <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Con PDF adjunto" />}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {fechaES(f.fecha)} · {ETIQUETA_CATEGORIA[f.categoria]}
                      {f.numero_factura ? ` · Nº ${f.numero_factura}` : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="num font-semibold">{eur(f.total)}</div>
                    <div className="num text-xs text-muted-foreground">base {eur(f.base_imponible)}</div>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {insignias(f).map((i) => <Badge key={i.texto} tone={i.tono}>{i.texto}</Badge>)}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editarId && (
        <EditarGasto
          gastoId={editarId}
          onClose={() => setEditarId(null)}
          onCambio={() => {
            setEditarId(null);
            void cargar();
          }}
        />
      )}
      {manual && (
        <RevisionGasto
          borradorInicial={manual}
          onClose={() => setManual(null)}
          onGuardado={() => {
            setManual(null);
            void cargar();
          }}
        />
      )}
    </div>
  );
}
