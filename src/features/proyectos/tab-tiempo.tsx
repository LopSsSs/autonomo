"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, FileText, Trash2 } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, ErrorBox, Field, IconButton, Input, Modal, Select, Spinner, Stat } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, fechaES, hoyISO, r2, sumarDias } from "@/lib/utils";
import { errMsg, nulo, traerTodo } from "@/features/panel/comun";
import { duracion, horasDecimal, minutosRegistro, parseHoras, type Proyecto, type RegistroTiempo, type TerceroMin } from "./tipos";

const IVAS = [21, 10, 4, 0];

/** Horas registradas: listado, alta manual y «Facturar horas» (borrador de factura + rpc facturar_horas). */
export function TabTiempo({
  proyectos, clientes, filtroProyecto, version, onCambio,
}: {
  proyectos: Proyecto[];
  clientes: TerceroMin[];
  filtroProyecto: string | null;
  version: number;
  onCambio: () => void;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const router = useRouter();
  const [registros, setRegistros] = React.useState<RegistroTiempo[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [soloPendientes, setSoloPendientes] = React.useState(false);
  const [elegidos, setElegidos] = React.useState<Set<string>>(new Set());
  const [facturando, setFacturando] = React.useState(false);
  const [recarga, setRecarga] = React.useState(0);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const filas = await traerTodo<RegistroTiempo>((d, h) => {
          let q = sb.from("registros_tiempo").select("*").eq("empresa_id", empresa.id);
          if (filtroProyecto) q = q.eq("proyecto_id", filtroProyecto);
          return q.order("inicio", { ascending: false }).order("id").range(d, h);
        });
        if (!vivo) return;
        setRegistros(filas.map((r) => ({ ...r, tarifa_hora: r.tarifa_hora === null ? null : Number(r.tarifa_hora), minutos: r.minutos === null ? null : Number(r.minutos) })));
        setElegidos(new Set());
        setError(null);
      } catch (e) {
        if (vivo) setError(errMsg(e));
      }
    })();
    return () => { vivo = false; };
  }, [sb, empresa.id, filtroProyecto, version, recarga]);

  const proyecto = (id: string | null) => proyectos.find((p) => p.id === id);
  const facturables = (r: RegistroTiempo) => r.facturable && r.fin !== null && r.facturado_en_documento_id === null;
  const tarifaDe = (r: RegistroTiempo) => r.tarifa_hora ?? proyecto(r.proyecto_id)?.tarifa_hora ?? 0;
  const importeDe = (r: RegistroTiempo) => r2(((r.minutos ?? 0) / 60) * tarifaDe(r));

  const visibles = React.useMemo(() => (registros ?? []).filter((r) => (soloPendientes ? facturables(r) : true)), [registros, soloPendientes]);
  const totalMin = (registros ?? []).filter((r) => r.fin).reduce((s, r) => s + (r.minutos ?? 0), 0);
  const pendientes = (registros ?? []).filter(facturables);
  const pendMin = pendientes.reduce((s, r) => s + (r.minutos ?? 0), 0);
  const pendImporte = pendientes.reduce((s, r) => s + importeDe(r), 0);

  const alternar = (id: string) => setElegidos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const todosMarcados = visibles.filter(facturables).length > 0 && visibles.filter(facturables).every((r) => elegidos.has(r.id));
  const marcarTodos = () => setElegidos(todosMarcados ? new Set() : new Set(visibles.filter(facturables).map((r) => r.id)));

  const eliminar = async (r: RegistroTiempo) => {
    const { error: e } = await sb.from("registros_tiempo").delete().eq("id", r.id);
    if (e) return toast.error(errMsg(e));
    toast.ok("Registro eliminado");
    setRecarga((n) => n + 1);
    onCambio();
  };

  const seleccion = (registros ?? []).filter((r) => elegidos.has(r.id));

  if (error && !registros) return <ErrorBox message={error} />;
  if (!registros) return <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>;

  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Horas registradas" value={duracion(totalMin)} icon={<Clock className="h-4 w-4" />} />
        <Stat label="Sin facturar" value={duracion(pendMin)} tone={pendMin > 0 ? "acento" : undefined} hint={`${pendientes.length} registro${pendientes.length === 1 ? "" : "s"}`} />
        <Stat label="Importe pendiente (sin IVA)" value={eur(pendImporte)} tone="acento" />
        <Card className="col-span-2 flex items-center justify-between gap-2 lg:col-span-1">
          <div className="text-xs text-muted-foreground">{seleccion.length > 0 ? `${seleccion.length} seleccionado${seleccion.length === 1 ? "" : "s"}` : "Marca las horas a facturar"}</div>
          <Button variant="primary" icon={<FileText className="h-4 w-4" />} disabled={seleccion.length === 0} onClick={() => setFacturando(true)}>Facturar horas</Button>
        </Card>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <Chip active={!soloPendientes} onClick={() => setSoloPendientes(false)}>Todas</Chip>
        <Chip active={soloPendientes} onClick={() => setSoloPendientes(true)}>Sin facturar</Chip>
      </div>
      <ErrorBox message={error} />

      {visibles.length === 0 ? (
        <Card><EmptyState icon={<Clock className="h-8 w-8" />} title={soloPendientes ? "No hay horas pendientes de facturar" : "Aún no hay horas registradas"} text="Usa el cronómetro o añade horas manualmente." /></Card>
      ) : (
        <Card className="!p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="glass-table">
              <thead>
                <tr>
                  <th className="w-10">
                    <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={todosMarcados} onChange={marcarTodos} aria-label="Marcar todas las horas facturables" />
                  </th>
                  <th>Fecha</th><th>Proyecto</th><th>Descripción</th><th>Duración</th><th className="text-right">Importe</th><th>Estado</th><th><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((r) => {
                  const p = proyecto(r.proyecto_id);
                  const puede = facturables(r);
                  return (
                    <tr key={r.id}>
                      <td>
                        {puede && <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={elegidos.has(r.id)} onChange={() => alternar(r.id)} aria-label={`Seleccionar horas del ${fechaES(r.inicio)}`} />}
                      </td>
                      <td className="num whitespace-nowrap">{fechaES(r.inicio)}</td>
                      <td>{p?.nombre ?? "—"}</td>
                      <td className="max-w-[16rem] truncate">{r.descripcion ?? "—"}</td>
                      <td className="num whitespace-nowrap">{r.fin ? duracion(minutosRegistro(r, Date.now())) : "En marcha"}</td>
                      <td className="num text-right">{r.fin && r.facturable ? eur(importeDe(r)) : "—"}</td>
                      <td>
                        {r.facturado_en_documento_id ? <Link href={`/facturacion/${r.facturado_en_documento_id}`}><Badge tone="ok">Facturado</Badge></Link>
                          : !r.fin ? <Badge tone="info">En marcha</Badge>
                          : <Badge tone={r.facturable ? "warn" : "neutral"}>{r.facturable ? "Sin facturar" : "No facturable"}</Badge>}
                      </td>
                      <td className="text-right">
                        {!r.facturado_en_documento_id && r.fin && (
                          <IconButton label="Eliminar registro de tiempo" className="h-8 w-8" onClick={() => eliminar(r)}><Trash2 className="h-4 w-4" /></IconButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ModalFacturar
        abierto={facturando}
        registros={seleccion}
        proyectos={proyectos}
        clientes={clientes}
        onCerrar={() => setFacturando(false)}
        onFacturado={(id) => { onCambio(); router.push(`/facturacion/${id}`); }}
      />
    </div>
  );
}

/** Resumen y confirmación antes de crear el borrador de factura con las horas elegidas. */
function ModalFacturar({
  abierto, registros, proyectos, clientes, onCerrar, onFacturado,
}: {
  abierto: boolean;
  registros: RegistroTiempo[];
  proyectos: Proyecto[];
  clientes: TerceroMin[];
  onCerrar: () => void;
  onFacturado: (documentoId: string) => void;
}) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const [iva, setIva] = React.useState("21");
  const [trabajando, setTrabajando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => { if (abierto) { setError(null); setIva("21"); } }, [abierto]);

  const terceroDe = (r: RegistroTiempo) => r.tercero_id ?? proyectos.find((p) => p.id === r.proyecto_id)?.tercero_id ?? null;
  const terceros = [...new Set(registros.map(terceroDe))];
  const unCliente = terceros.length === 1 && terceros[0] !== null;
  const cliente = unCliente ? clientes.find((c) => c.id === terceros[0]) : undefined;
  const proyectosUnicos = [...new Set(registros.map((r) => r.proyecto_id))];
  const tarifa = (r: RegistroTiempo) => r.tarifa_hora ?? proyectos.find((p) => p.id === r.proyecto_id)?.tarifa_hora ?? 0;
  const minutos = registros.reduce((s, r) => s + (r.minutos ?? 0), 0);
  const base = registros.reduce((s, r) => s + r2(((r.minutos ?? 0) / 60) * tarifa(r)), 0);
  const sinTarifa = registros.filter((r) => tarifa(r) <= 0).length;

  const crear = async () => {
    if (!unCliente || !cliente) return;
    setTrabajando(true);
    setError(null);
    let docId: string | null = null;
    try {
      // Las horas sin tarifa propia heredan la del proyecto (aún no están facturadas, así que se pueden actualizar).
      // Una sola petición por tarifa distinta, en paralelo (antes: una por registro, en serie).
      const porTarifa = new Map<number, string[]>();
      for (const r of registros.filter((x) => x.tarifa_hora === null)) {
        const t = proyectos.find((p) => p.id === r.proyecto_id)?.tarifa_hora;
        if (t) porTarifa.set(t, [...(porTarifa.get(t) ?? []), r.id]);
      }
      const res = await Promise.all([...porTarifa].map(([t, ids]) => sb.from("registros_tiempo").update({ tarifa_hora: t }).in("id", ids)));
      const fallo = res.find((r) => r.error)?.error;
      if (fallo) throw fallo;
      const vence = sumarDias(hoyISO(), cliente.condiciones_pago_dias);
      const { data, error: e1 } = await sb.from("documentos").insert({
        empresa_id: empresa.id,
        tipo: "factura",
        tercero_id: cliente.id,
        proyecto_id: proyectosUnicos.length === 1 ? proyectosUnicos[0] : null,
        fecha_emision: hoyISO(),
        fecha_vencimiento: vence,
        forma_pago: cliente.forma_pago,
        iban_cobro: empresa.iban,
      }).select("id").single();
      if (e1) throw e1;
      docId = (data as { id: string }).id;
      const { error: e2 } = await sb.rpc("facturar_horas", { p_documento: docId, p_registros: registros.map((r) => r.id), p_iva: Number(iva) });
      if (e2) throw e2;
      onCerrar();
      onFacturado(docId);
    } catch (e) {
      if (docId) await sb.from("documentos").delete().eq("id", docId); // no dejar borradores vacíos
      setError(errMsg(e));
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title="Facturar horas"
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={trabajando} disabled={!unCliente} onClick={crear}>Crear borrador de factura</Button>
        </>
      }
    >
      <div className="grid gap-3 text-sm">
        {!unCliente ? (
          <div className="rounded-2xl border border-yellow-400/30 bg-yellow-500/10 px-4 py-3 text-yellow-100">
            {terceros.includes(null)
              ? "Algunas horas no tienen cliente: asigna sus proyectos a un cliente para poder facturarlas."
              : "Has marcado horas de varios clientes. Factura cada cliente por separado."}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-xs text-muted-foreground">Cliente</div><div className="font-medium">{cliente?.nombre}</div></div>
              <div><div className="text-xs text-muted-foreground">Horas</div><div className="num font-medium">{duracion(minutos)} ({horasDecimal(minutos)} h)</div></div>
              <div><div className="text-xs text-muted-foreground">Registros</div><div className="num font-medium">{registros.length}</div></div>
              <div><div className="text-xs text-muted-foreground">Base estimada</div><div className="num font-medium">{eur(base)}</div></div>
            </div>
            <Field label="IVA de las líneas">
              <Select value={iva} onChange={(e) => setIva(e.target.value)}>
                {IVAS.map((v) => <option key={v} value={v}>{v} %</option>)}
              </Select>
            </Field>
            {sinTarifa > 0 && (
              <div className="rounded-2xl border border-yellow-400/30 bg-yellow-500/10 px-4 py-3 text-yellow-100">
                {sinTarifa} registro{sinTarifa === 1 ? "" : "s"} sin tarifa se facturará{sinTarifa === 1 ? "" : "n"} a 0 €. Podrás corregirlo en el borrador o fijar la tarifa en el proyecto.
              </div>
            )}
            <p className="text-muted-foreground">Se creará un borrador de factura con una línea por registro y se abrirá para que lo revises y lo emitas.</p>
          </>
        )}
        <ErrorBox message={error} />
      </div>
    </Modal>
  );
}

/** Alta manual de horas (sin cronómetro). */
export function ModalHorasManuales({
  abierto, proyectos, proyectoInicial, onCerrar, onGuardado,
}: {
  abierto: boolean;
  proyectos: Proyecto[];
  proyectoInicial: string | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa, userId } = useEmpresa();
  const [proyectoId, setProyectoId] = React.useState("");
  const [fecha, setFecha] = React.useState(hoyISO());
  const [tiempo, setTiempo] = React.useState("");
  const [descripcion, setDescripcion] = React.useState("");
  const [facturable, setFacturable] = React.useState(true);
  const [intento, setIntento] = React.useState(false);
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!abierto) return;
    setProyectoId(proyectoInicial ?? "");
    setFecha(hoyISO());
    setTiempo("");
    setDescripcion("");
    setFacturable(true);
    setIntento(false);
    setError(null);
  }, [abierto, proyectoInicial]);

  const minutos = parseHoras(tiempo);
  const errTiempo = intento && minutos === null ? "Indica el tiempo: 1,5 · 1:30 · 1h30 · 45m (máximo 24 h)." : undefined;

  const guardar = async () => {
    setIntento(true);
    if (minutos === null || !fecha) return;
    setGuardando(true);
    setError(null);
    const proyecto = proyectos.find((p) => p.id === proyectoId);
    const inicio = new Date(`${fecha}T09:00:00`);
    const fin = new Date(inicio.getTime() + minutos * 60_000);
    const { error: e } = await sb.from("registros_tiempo").insert({
      empresa_id: empresa.id,
      user_id: userId,
      proyecto_id: proyecto?.id ?? null,
      tercero_id: proyecto?.tercero_id ?? null,
      descripcion: nulo(descripcion),
      inicio: inicio.toISOString(),
      fin: fin.toISOString(),
      minutos,
      facturable,
      tarifa_hora: proyecto?.tarifa_hora ?? null,
    });
    setGuardando(false);
    if (e) return setError(errMsg(e));
    toast.ok(`${duracion(minutos)} registrados`);
    onGuardado();
    onCerrar();
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title="Añadir horas manualmente"
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar}>Registrar horas</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Proyecto" className="sm:col-span-2">
          <Select value={proyectoId} onChange={(e) => setProyectoId(e.target.value)}>
            <option value="">Sin proyecto</option>
            {proyectos.filter((p) => p.estado === "activo" || p.id === proyectoId).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Select>
        </Field>
        <Field label="Fecha">
          <Input type="date" value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
        </Field>
        <Field label="Tiempo" error={errTiempo} hint="1,5 · 1:30 · 1h30 · 45m">
          <Input value={tiempo} onChange={(e) => setTiempo(e.target.value)} inputMode="text" autoFocus />
        </Field>
        <Field label="Descripción" className="sm:col-span-2">
          <Input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="¿Qué hiciste?" />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={facturable} onChange={(e) => setFacturable(e.target.checked)} />
          Horas facturables
        </label>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
