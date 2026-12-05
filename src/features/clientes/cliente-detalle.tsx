"use client";
import { SoloEscritura } from "@/components/solo-escritura";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ArrowLeft, FilePlus2, Mail, MessageCircle, Pencil, Phone, Trash2 } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorBox, Modal, PageHeader, Spinner, Stat, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, fechaES } from "@/lib/utils";
import { errMsg, traerTodo } from "@/features/panel/comun";
import { ESTADO_TONO, estadoVisible, etiquetaEstado } from "@/features/facturacion/estados";
import { TIPO_LABEL, type Documento } from "@/features/facturacion/tipos";
import { enlaceWhatsApp } from "@/features/facturacion/compartir";
import {
  duracion, ESTADO_PROYECTO_LABEL, ESTADO_TAREA_LABEL, minutosRegistro, PRIORIDAD_LABEL,
  type Proyecto, type RegistroTiempo, type Tarea,
} from "@/features/proyectos/tipos";
import { FormCliente } from "./form-cliente";
import { mensajeErrorTercero, TIPO_TERCERO_LABEL, type Cliente360, type Tercero } from "./tipos";

type DocFila = Pick<Documento, "id" | "tipo" | "estado" | "numero_completo" | "fecha_emision" | "fecha_vencimiento" | "total" | "emitido_at">;
type Seccion = "documentos" | "proyectos" | "tareas" | "tiempo";

type Datos = {
  tercero: Tercero;
  v360: Cliente360 | null;
  pendienteCobro: number;
  docs: DocFila[];
  proyectos: Proyecto[];
  tareas: Tarea[];
  tiempo: RegistroTiempo[];
};

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{etiqueta}</div>
      <div className="break-words text-sm">{children || "—"}</div>
    </div>
  );
}

/** Vista 360° de un cliente: contacto, cifras (v_cliente_360), documentos, proyectos, tareas y tiempo. */
export function ClienteDetalle({ id }: { id: string }) {
  const sb = useSupabase();
  const router = useRouter();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [datos, setDatos] = React.useState<Datos | null>(null);
  const [noExiste, setNoExiste] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [seccion, setSeccion] = React.useState<Seccion>("documentos");
  const [editando, setEditando] = React.useState(false);
  const [borrando, setBorrando] = React.useState(false);
  const [confirmarBorrado, setConfirmarBorrado] = React.useState(false);
  const [version, setVersion] = React.useState(0);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { data: t, error: e0 } = await sb.from("terceros").select("*").eq("id", id).eq("empresa_id", empresa.id).maybeSingle();
        if (e0) throw e0;
        if (!t) { if (vivo) setNoExiste(true); return; }

        const [v, docs, proys, pend, tareasDirectas, tiempoDirecto] = await Promise.all([
          sb.from("v_cliente_360").select("*").eq("tercero_id", id).maybeSingle(),
          sb.from("documentos").select("id,tipo,estado,numero_completo,fecha_emision,fecha_vencimiento,total,emitido_at").eq("tercero_id", id)
            .order("created_at", { ascending: false }).limit(200),
          sb.from("proyectos").select("*").eq("tercero_id", id).order("created_at", { ascending: false }),
          traerTodo<{ pendiente: number }>((d, h) => sb.from("v_cobros_pendientes").select("pendiente").eq("tercero_id", id).order("id").range(d, h)),
          sb.from("tareas").select("*").eq("tercero_id", id).order("created_at", { ascending: false }).limit(200),
          sb.from("registros_tiempo").select("*").eq("tercero_id", id).order("inicio", { ascending: false }).limit(200),
        ]);
        for (const r of [v, docs, proys, tareasDirectas, tiempoDirecto]) if (r.error) throw r.error;

        const proyectos = ((proys.data ?? []) as Proyecto[]).map((p) => ({ ...p, horas_presupuestadas: p.horas_presupuestadas === null ? null : Number(p.horas_presupuestadas), tarifa_hora: p.tarifa_hora === null ? null : Number(p.tarifa_hora) }));
        // Tareas y horas que cuelgan de sus proyectos aunque no lleven el cliente directamente.
        const idsProy = proyectos.map((p) => p.id);
        let tareas = (tareasDirectas.data ?? []) as Tarea[];
        let tiempo = (tiempoDirecto.data ?? []) as RegistroTiempo[];
        if (idsProy.length > 0) {
          const [t2, r2] = await Promise.all([
            sb.from("tareas").select("*").in("proyecto_id", idsProy).limit(300),
            sb.from("registros_tiempo").select("*").in("proyecto_id", idsProy).order("inicio", { ascending: false }).limit(300),
          ]);
          if (t2.error) throw t2.error;
          if (r2.error) throw r2.error;
          const unir = <T extends { id: string }>(a: T[], b: T[]) => [...new Map([...a, ...b].map((x) => [x.id, x])).values()];
          tareas = unir(tareas, (t2.data ?? []) as Tarea[]);
          tiempo = unir(tiempo, (r2.data ?? []) as RegistroTiempo[]).sort((x, y) => y.inicio.localeCompare(x.inicio));
        }
        if (!vivo) return;
        const v360 = v.data as Cliente360 | null;
        setDatos({
          tercero: t as Tercero,
          v360: v360 ? { ...v360, facturado: Number(v360.facturado), cobrado: Number(v360.cobrado), pendiente: Number(v360.pendiente), horas: Number(v360.horas), horas_sin_facturar: Number(v360.horas_sin_facturar) } : null,
          pendienteCobro: pend.reduce((s, c) => s + Number(c.pendiente), 0),
          docs: ((docs.data ?? []) as DocFila[]).map((d) => ({ ...d, total: Number(d.total) })),
          proyectos,
          tareas: tareas.map((x) => ({ ...x, orden: Number(x.orden) })),
          tiempo,
        });
        setError(null);
      } catch (e) {
        if (vivo) setError(errMsg(e));
      }
    })();
    return () => { vivo = false; };
  }, [sb, id, empresa.id, version]);

  const alternarArchivo = async () => {
    if (!datos) return;
    const activo = !datos.tercero.activo;
    const { error: e } = await sb.from("terceros").update({ activo }).eq("id", id);
    if (e) return toast.error(errMsg(e));
    toast.ok(activo ? "Contacto reactivado" : "Contacto archivado");
    setVersion((v) => v + 1);
  };

  const eliminar = async () => {
    setBorrando(true);
    const { error: e } = await sb.from("terceros").delete().eq("id", id);
    setBorrando(false);
    setConfirmarBorrado(false);
    if (e) return setError(mensajeErrorTercero(errMsg(e)));
    toast.ok("Contacto eliminado");
    router.replace("/clientes");
  };

  if (noExiste) {
    return (
      <Card>
        <EmptyState title="Contacto no encontrado" text="Puede que se haya eliminado o que no pertenezca a esta empresa." action={<Link href="/clientes" className="glass-btn">Volver a clientes</Link>} />
      </Card>
    );
  }
  if (!datos) {
    return error ? <ErrorBox message={error} /> : <div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>;
  }

  const { tercero: t, v360 } = datos;
  const esCliente = t.tipo === "cliente" || t.tipo === "ambos";
  const nuevoDoc = (tipo: string) => `/facturacion/nuevo?tipo=${tipo}&cliente=${t.id}`;
  const direccion = [t.direccion, [t.cp, t.ciudad].filter(Boolean).join(" "), t.provincia].filter(Boolean).join(", ");
  const nombreProyecto = (pid: string | null) => datos.proyectos.find((p) => p.id === pid)?.nombre ?? null;

  return (
    <div>
      <div className="mb-3">
        <Link href="/clientes" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />Clientes
        </Link>
      </div>
      <PageHeader
        title={t.nombre}
        subtitle={`${TIPO_TERCERO_LABEL[t.tipo]}${t.nif ? ` · ${t.nif}` : ""}${t.activo ? "" : " · archivado"}`}
        actions={
          <>
            <SoloEscritura>
            {esCliente && (
              <>
                <Link href={nuevoDoc("presupuesto")} className="glass-btn"><FilePlus2 className="h-4 w-4" />Presupuesto</Link>
                <Link href={nuevoDoc("factura")} className="glass-btn-primary"><FilePlus2 className="h-4 w-4" />Factura</Link>
              </>
            )}
            <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setEditando(true)}>Editar</Button>
            </SoloEscritura>
          </>
        }
      />
      <ErrorBox message={error} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Facturado (base)" value={eur(v360?.facturado ?? 0)} tone="acento" hint="Facturas y rectificativas emitidas" />
        <Stat label="Cobrado" value={eur(v360?.cobrado ?? 0)} tone="ok" />
        <Stat label="Pendiente de cobro" value={eur(datos.pendienteCobro)} tone={datos.pendienteCobro > 0 ? "bad" : "ok"} hint="Importe con IVA, según Cobros" />
        <Stat label="Horas" value={`${(v360?.horas ?? 0).toFixed(1).replace(".", ",")} h`} hint={`${(v360?.horas_sin_facturar ?? 0).toFixed(1).replace(".", ",")} h sin facturar`} />
      </div>

      <Card className="mb-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Dato etiqueta="Persona de contacto">{t.persona_contacto}</Dato>
          <Dato etiqueta="Correo">{t.email && <a className="texto-acento hover:underline" href={`mailto:${t.email}`}>{t.email}</a>}</Dato>
          <Dato etiqueta="Teléfono">{t.telefono && <a className="texto-acento hover:underline" href={`tel:${t.telefono.replace(/\s+/g, "")}`}>{t.telefono}</a>}</Dato>
          <Dato etiqueta="Dirección">{direccion}{t.pais && t.pais !== "ES" ? ` (${t.pais})` : ""}</Dato>
          <Dato etiqueta="Condiciones de pago">{t.condiciones_pago_dias === 0 ? "Pago inmediato" : `${t.condiciones_pago_dias} días`}{t.forma_pago ? ` · ${t.forma_pago}` : ""}</Dato>
          <Dato etiqueta="IBAN"><span className="num">{t.iban}</span></Dato>
          <Dato etiqueta="Recargo de equivalencia">{t.recargo_equivalencia ? "Sí" : "No"}</Dato>
          <Dato etiqueta="Notas">{t.notas}</Dato>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-3">
          {t.email && <a className="glass-btn" href={`mailto:${t.email}`}><Mail className="h-4 w-4" />Escribir</a>}
          {t.telefono && <a className="glass-btn" href={`tel:${t.telefono.replace(/\s+/g, "")}`}><Phone className="h-4 w-4" />Llamar</a>}
          {t.telefono && <a className="glass-btn" href={enlaceWhatsApp(t.telefono, "")} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" />WhatsApp</a>}
          <Button variant="ghost" icon={t.activo ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />} onClick={alternarArchivo}>{t.activo ? "Archivar" : "Reactivar"}</Button>
          <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmarBorrado(true)}>Eliminar</Button>
        </div>
      </Card>

      <div className="mb-4">
        <Tabs<Seccion>
          value={seccion}
          onChange={setSeccion}
          items={[
            { id: "documentos", label: "Documentos", count: datos.docs.length },
            { id: "proyectos", label: "Proyectos", count: datos.proyectos.length },
            { id: "tareas", label: "Tareas", count: datos.tareas.length },
            { id: "tiempo", label: "Tiempo", count: datos.tiempo.length },
          ]}
        />
      </div>

      {seccion === "documentos" && (
        datos.docs.length === 0 ? (
          <Card>
            <EmptyState title="Sin documentos" text="Aún no has creado presupuestos ni facturas para este contacto." action={esCliente ? <Link href={nuevoDoc("factura")} className="glass-btn-primary"><FilePlus2 className="h-4 w-4" />Crear factura</Link> : undefined} />
          </Card>
        ) : (
          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead><tr><th>Documento</th><th>Tipo</th><th>Fecha</th><th>Vence</th><th>Estado</th><th className="text-right">Total</th></tr></thead>
                <tbody>
                  {datos.docs.map((d) => {
                    const e = estadoVisible(d);
                    return (
                      <tr key={d.id}>
                        <td><Link href={`/facturacion/${d.id}`} className="num font-medium texto-acento hover:underline">{d.numero_completo ?? "Borrador"}</Link></td>
                        <td>{TIPO_LABEL[d.tipo]}</td>
                        <td className="num">{fechaES(d.fecha_emision)}</td>
                        <td className="num">{fechaES(d.fecha_vencimiento)}</td>
                        <td><Badge tone={ESTADO_TONO[e]}>{etiquetaEstado(d.tipo, e)}</Badge></td>
                        <td className="num text-right">{eur(d.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )
      )}

      {seccion === "proyectos" && (
        datos.proyectos.length === 0 ? (
          <Card><EmptyState title="Sin proyectos" text="Crea un proyecto desde Proyectos y asígnalo a este cliente." action={<Link href="/proyectos" className="glass-btn">Ir a proyectos</Link>} /></Card>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {datos.proyectos.map((p) => (
              <li key={p.id}>
                <Link href={`/proyectos?proyecto=${p.id}`} className="glass-card block transition hover:brightness-110">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 font-semibold">{p.nombre}</div>
                    <Badge tone={p.estado === "activo" ? "ok" : p.estado === "pausado" ? "warn" : "neutral"}>{ESTADO_PROYECTO_LABEL[p.estado]}</Badge>
                  </div>
                  {p.descripcion && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{p.descripcion}</p>}
                  <div className="num mt-2 text-xs text-muted-foreground">
                    {p.horas_presupuestadas !== null ? `${p.horas_presupuestadas} h presupuestadas` : "Sin presupuesto de horas"}
                    {p.tarifa_hora !== null ? ` · ${eur(p.tarifa_hora)}/h` : ""}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )
      )}

      {seccion === "tareas" && (
        datos.tareas.length === 0 ? (
          <Card><EmptyState title="Sin tareas" text="Las tareas del cliente y de sus proyectos aparecerán aquí." action={<Link href="/proyectos" className="glass-btn">Ir al tablero</Link>} /></Card>
        ) : (
          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead><tr><th>Tarea</th><th>Proyecto</th><th>Prioridad</th><th>Vence</th><th>Estado</th></tr></thead>
                <tbody>
                  {datos.tareas.map((x) => (
                    <tr key={x.id}>
                      <td>{x.titulo}</td>
                      <td>{nombreProyecto(x.proyecto_id) ?? "—"}</td>
                      <td>{PRIORIDAD_LABEL[x.prioridad] ?? x.prioridad}</td>
                      <td className="num">{fechaES(x.vencimiento)}</td>
                      <td><Badge tone={x.estado === "hecha" ? "ok" : x.estado === "en_curso" ? "info" : "neutral"}>{ESTADO_TAREA_LABEL[x.estado]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      )}

      {seccion === "tiempo" && (
        datos.tiempo.length === 0 ? (
          <Card><EmptyState title="Sin horas registradas" text="Usa el cronómetro de Proyectos para registrar el tiempo dedicado a este cliente." action={<Link href="/proyectos" className="glass-btn">Ir al cronómetro</Link>} /></Card>
        ) : (
          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead><tr><th>Fecha</th><th>Proyecto</th><th>Descripción</th><th>Duración</th><th>Estado</th></tr></thead>
                <tbody>
                  {datos.tiempo.map((r) => (
                    <tr key={r.id}>
                      <td className="num whitespace-nowrap">{fechaES(r.inicio)}</td>
                      <td>{nombreProyecto(r.proyecto_id) ?? "—"}</td>
                      <td className="max-w-[18rem] truncate">{r.descripcion ?? "—"}</td>
                      <td className="num whitespace-nowrap">{r.fin ? duracion(minutosRegistro(r, Date.now())) : "En marcha"}</td>
                      <td>
                        {r.facturado_en_documento_id ? <Link href={`/facturacion/${r.facturado_en_documento_id}`}><Badge tone="ok">Facturado</Badge></Link>
                          : <Badge tone={r.facturable ? "warn" : "neutral"}>{r.facturable ? "Sin facturar" : "No facturable"}</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      )}

      <FormCliente abierto={editando} onCerrar={() => setEditando(false)} tercero={t} onGuardado={() => setVersion((v) => v + 1)} />
      <Modal
        open={confirmarBorrado}
        onClose={() => setConfirmarBorrado(false)}
        size="sm"
        title="Eliminar contacto"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmarBorrado(false)}>Cancelar</Button>
            <Button variant="danger" loading={borrando} onClick={eliminar}>Eliminar</Button>
          </>
        }
      >
        <p className="text-sm">
          Se eliminará <strong>{t.nombre}</strong>. Si tiene documentos, proyectos o gastos asociados no se podrá borrar y te recomendamos <strong>archivarlo</strong>, que conserva el historial.
        </p>
      </Modal>
    </div>
  );
}
