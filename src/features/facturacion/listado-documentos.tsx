"use client";
import { SoloEscritura } from "@/components/solo-escritura";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FilePlus2, FileText, Search } from "lucide-react";
import { Badge, Card, EmptyState, ErrorBox, Input, PageHeader, Select, Spinner, Stat, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { eur, fechaES } from "@/lib/utils";
import { useDebounce, useVista } from "@/lib/use-vista";
import { mensajeError } from "./datos";
import { pendienteDe } from "./pendiente";
import { ESTADO_TONO, esFactura, estadoVisible, estadosDeTipo, etiquetaEstado } from "./estados";
import { TIPO_LABEL, TIPO_PLURAL, TIPOS_DOC, type Documento, type EstadoDoc, type TipoDoc } from "./tipos";
/** Lista vacía estable (una nueva en cada render invalidaría los useMemo). */const VACIO: never[] = [];

type Fila = Pick<
  Documento,
  "id" | "tipo" | "estado" | "numero_completo" | "fecha_emision" | "fecha_vencimiento" | "tercero_id" | "receptor_nombre" | "total" | "emitido_at" | "created_at"
>;
type FilaEmbebida = Fila & { terceros: { nombre: string } | null; pagos: { importe: number | string }[] | null };

const SIN_MAPA: Record<string, string> = {};
const SIN_MAPA_NUM: Record<string, number> = {};
/** Documentos por petición a la BD y filas pintadas por tanda (carga progresiva). */
const LOTE_BD = 2000;
const LOTE_PANTALLA = 100;

const COLUMNAS = "id,tipo,estado,numero_completo,fecha_emision,fecha_vencimiento,tercero_id,receptor_nombre,total,emitido_at,created_at";

function tabValida(v: string | null): TipoDoc {
  return TIPOS_DOC.includes(v as TipoDoc) ? (v as TipoDoc) : "factura";
}

/** Listado de documentos con pestañas por tipo, buscador, filtro de estado y totales. */
export function ListadoDocumentos() {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const router = useRouter();
  const params = useSearchParams();
  const tab = tabValida(params.get("tab"));

  const [q, setQ] = React.useState("");
  const qLenta = useDebounce(q, 200);
  const [estado, setEstado] = React.useState<EstadoDoc | "">("");

  // Una sola consulta con relaciones embebidas (nombre del cliente y cobros del documento) en vez de descargar
  // hasta 5.000 terceros y 5.000 cobros para cruzarlos en el navegador. Caché SWR por empresa.
  const [tope, setTope] = React.useState(LOTE_BD);
  const [mostrar, setMostrar] = React.useState(LOTE_PANTALLA);
  // Al cambiar de pestaña, filtro o búsqueda se vuelve a pintar desde el principio.
  React.useEffect(() => setMostrar(LOTE_PANTALLA), [tab, estado, qLenta]);

  const vista = useVista<{ docs: Fila[]; nombres: Record<string, string>; cobros: Record<string, number> }>("facturacion", { tope }, async () => {
    const { data, error: e } = await sb
      .from("documentos")
      .select(`${COLUMNAS},terceros(nombre),pagos(importe)`)
      .eq("empresa_id", empresa.id)
      .order("created_at", { ascending: false })
      .limit(tope);
    if (e) throw new Error(mensajeError(e));
    const filas = (data ?? []) as unknown as FilaEmbebida[];
    const nombres: Record<string, string> = {};
    const cobros: Record<string, number> = {};
    for (const f of filas) {
      if (f.tercero_id && f.terceros?.nombre) nombres[f.tercero_id] = f.terceros.nombre;
      const p = pendienteDe(f);
      if (p > 0) cobros[f.id] = p;
    }
    return { docs: filas.map(({ terceros: _t, pagos: _p, ...d }) => d), nombres, cobros };
  });
  const docs = vista.datos?.docs ?? (vista.error ? VACIO : null);
  const nombres = vista.datos?.nombres ?? SIN_MAPA;
  const cobros = vista.datos?.cobros ?? SIN_MAPA_NUM;
  const error = vista.error;

  const cambiarTab = (t: TipoDoc) => {
    setEstado("");
    router.replace(`/facturacion?tab=${t}`);
  };

  const cuentas = React.useMemo(() => {
    const r: Record<TipoDoc, number> = { presupuesto: 0, albaran: 0, factura: 0, rectificativa: 0 };
    for (const d of docs ?? []) r[d.tipo] += 1;
    return r;
  }, [docs]);

  const cliente = React.useCallback((d: Fila) => d.receptor_nombre ?? (d.tercero_id ? nombres[d.tercero_id] : null) ?? "Sin cliente", [nombres]);

  const filtrados = React.useMemo(() => {
    const txt = qLenta.trim().toLowerCase();
    return (docs ?? [])
      .filter((d) => d.tipo === tab)
      .filter((d) => !estado || estadoVisible(d) === estado)
      .filter((d) => !txt || `${d.numero_completo ?? ""} ${cliente(d)}`.toLowerCase().includes(txt));
  }, [docs, tab, estado, qLenta, cliente]);

  const emitidos = filtrados.filter((d) => d.emitido_at);
  const totalEmitido = emitidos.reduce((s, d) => s + Number(d.total), 0);
  const pendiente = filtrados.reduce((s, d) => s + (cobros[d.id] ?? 0), 0);
  const factura = esFactura(tab);

  return (
    <div>
      <PageHeader
        title="Facturación"
        subtitle="Presupuestos, albaranes, facturas y rectificativas"
        actions={
          tab === "rectificativa" ? undefined : (<SoloEscritura>
            <Link href={`/facturacion/nuevo?tipo=${tab}`} className="glass-btn-primary">
              <FilePlus2 className="h-4 w-4" />
              {tab === "presupuesto" ? "Nuevo presupuesto" : tab === "albaran" ? "Nuevo albarán" : "Nueva factura"}
            </Link></SoloEscritura>
          )
        }
      />

      <div className="mb-4">
        <Tabs<TipoDoc>
          value={tab}
          onChange={cambiarTab}
          items={TIPOS_DOC.map((t) => ({ id: t, label: TIPO_PLURAL[t], count: docs ? cuentas[t] : undefined }))}
        />
      </div>

      <ErrorBox message={error} />

      {docs === null && !error ? (
        <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>
      ) : docs ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Stat label={`${TIPO_PLURAL[tab]} mostrados`} value={filtrados.length} hint={`${emitidos.length} emitidos`} />
            <Stat label="Importe emitido" value={eur(totalEmitido)} tone="acento" />
            {factura && <Stat label="Pendiente de cobro" value={eur(pendiente)} tone={pendiente > 0 ? "bad" : "ok"} />}
          </div>

          <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="!pl-9"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar por número o cliente"
                aria-label="Buscar documentos"
                type="search"
              />
            </div>
            <Select value={estado} onChange={(e) => setEstado(e.target.value as EstadoDoc | "")} aria-label="Filtrar por estado">
              <option value="">Todos los estados</option>
              {estadosDeTipo(tab).map((s) => <option key={s} value={s}>{etiquetaEstado(tab, s)}</option>)}
            </Select>
          </div>

          {filtrados.length === 0 ? (
            <Card>
              <EmptyState
                icon={<FileText className="h-8 w-8" />}
                title={q || estado ? "Sin resultados" : `Aún no tienes ${TIPO_PLURAL[tab].toLowerCase()}`}
                text={q || estado ? "Prueba con otro texto o quita los filtros." : tab === "rectificativa" ? "Se crean desde una factura emitida, con el botón «Rectificar»." : undefined}
                action={
                  !q && !estado && tab !== "rectificativa" ? (
                    <Link href={`/facturacion/nuevo?tipo=${tab}`} className="glass-btn-primary"><FilePlus2 className="h-4 w-4" />Crear {TIPO_LABEL[tab].toLowerCase()}</Link>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <Card className="!p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="glass-table">
                  <thead>
                    <tr>
                      <th>Número</th>
                      <th>Cliente</th>
                      <th>Fecha</th>
                      {(factura || tab === "presupuesto") && <th>{tab === "presupuesto" ? "Válido hasta" : "Vence"}</th>}
                      <th>Estado</th>
                      <th className="text-right">Total</th>
                      {factura && <th className="text-right">Pendiente</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filtrados.slice(0, mostrar).map((d) => {
                      const e = estadoVisible(d);
                      return (
                        <tr key={d.id}>
                          <td>
                            <Link href={`/facturacion/${d.id}`} className="num font-medium texto-acento hover:underline">
                              {d.numero_completo ?? "Borrador"}
                            </Link>
                          </td>
                          <td>{cliente(d)}</td>
                          <td className="num">{fechaES(d.fecha_emision)}</td>
                          {(factura || tab === "presupuesto") && <td className="num">{fechaES(d.fecha_vencimiento)}</td>}
                          <td><Badge tone={ESTADO_TONO[e]}>{etiquetaEstado(d.tipo, e)}</Badge></td>
                          <td className="num text-right">{eur(d.total)}</td>
                          {factura && <td className="num text-right">{cobros[d.id] ? eur(cobros[d.id]) : "—"}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {(filtrados.length > mostrar || (docs.length >= tope && mostrar >= filtrados.length)) && (
            <div className="mt-4 flex flex-col items-center gap-1">
              <button
                type="button"
                className="glass-btn"
                onClick={() => (filtrados.length > mostrar ? setMostrar((m) => m + LOTE_PANTALLA) : setTope((t) => t + LOTE_BD))}
              >
                {filtrados.length > mostrar ? `Mostrar ${Math.min(LOTE_PANTALLA, filtrados.length - mostrar)} más` : "Cargar documentos más antiguos"}
              </button>
              <span className="text-xs text-muted-foreground">
                {filtrados.length > mostrar ? `Viendo ${mostrar} de ${filtrados.length}` : `Se han cargado los ${docs.length} documentos más recientes`}
              </span>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
