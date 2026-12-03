"use client";
import * as React from "react";
import { ChevronLeft, ChevronRight, ListTodo, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorBox, Field, IconButton, Input, Modal, Select, Spinner, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { cn, fechaES, hoyISO } from "@/lib/utils";
import { errMsg, nulo, traerTodo } from "@/features/panel/comun";
import type { EstadoCronometro } from "./cronometro";
import { COLUMNAS_TABLERO, ESTADO_TAREA_LABEL, ordenEnHueco, PRIORIDAD_LABEL, type EstadoTarea, type Proyecto, type Tarea } from "./tipos";

type FormTarea = { titulo: string; descripcion: string; proyecto_id: string; prioridad: string; vencimiento: string; estado: EstadoTarea };

const COLOR_COLUMNA: Record<EstadoTarea, string> = {
  pendiente: "text-muted-foreground",
  en_curso: "text-orange-200",
  hecha: "text-green-300",
};

/** Kanban de tareas: arrastrar y soltar (HTML5) o botones para mover; cronómetro por tarea. */
export function Tablero({
  proyectos, filtroProyecto, cron, version, onCambio,
}: {
  proyectos: Proyecto[];
  filtroProyecto: string | null;
  cron: EstadoCronometro;
  version: number;
  onCambio: () => void;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [tareas, setTareas] = React.useState<Tarea[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [arrastrando, setArrastrando] = React.useState<string | null>(null);
  const [sobre, setSobre] = React.useState<EstadoTarea | null>(null);
  const [editando, setEditando] = React.useState<Tarea | "nueva" | null>(null);
  const [recarga, setRecarga] = React.useState(0);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const filas = await traerTodo<Tarea>((d, h) => {
          let q = sb.from("tareas").select("*").eq("empresa_id", empresa.id);
          if (filtroProyecto) q = q.eq("proyecto_id", filtroProyecto);
          return q.order("orden", { ascending: true }).order("id").range(d, h);
        });
        if (!vivo) return;
        setTareas(filas.map((t) => ({ ...t, orden: Number(t.orden), prioridad: Number(t.prioridad) })));
        setError(null);
      } catch (e) {
        if (vivo) setError(errMsg(e));
      }
    })();
    return () => { vivo = false; };
  }, [sb, empresa.id, filtroProyecto, version, recarga]);

  const porColumna = React.useMemo(() => {
    const m: Record<EstadoTarea, Tarea[]> = { pendiente: [], en_curso: [], hecha: [] };
    for (const t of tareas ?? []) m[t.estado].push(t);
    for (const k of COLUMNAS_TABLERO) m[k].sort((a, b) => a.orden - b.orden);
    return m;
  }, [tareas]);

  /** Mueve una tarea a `estado`, a la posición `indice` (null = al final), con actualización optimista. */
  const mover = async (id: string, estado: EstadoTarea, indice: number | null) => {
    const t = (tareas ?? []).find((x) => x.id === id);
    if (!t) return;
    const resto = porColumna[estado].filter((x) => x.id !== id);
    const orden = ordenEnHueco(resto.map((x) => x.orden), indice ?? resto.length);
    if (t.estado === estado && Math.abs(t.orden - orden) < 1e-9) return;
    const anterior = tareas;
    setTareas((l) => (l ?? []).map((x) => (x.id === id ? { ...x, estado, orden } : x)));
    const { error: e } = await sb.from("tareas").update({ estado, orden }).eq("id", id);
    if (e) {
      setTareas(anterior);
      toast.error(errMsg(e));
      return;
    }
    onCambio();
  };

  const soltar = (estado: EstadoTarea, indice: number | null) => {
    const id = arrastrando;
    setArrastrando(null);
    setSobre(null);
    if (id) void mover(id, estado, indice);
  };

  const eliminar = async (t: Tarea) => {
    const { error: e } = await sb.from("tareas").delete().eq("id", t.id);
    if (e) return toast.error(/foreign key/i.test(e.message) ? "Hay horas registradas en esta tarea; no se puede eliminar." : errMsg(e));
    setTareas((l) => (l ?? []).filter((x) => x.id !== t.id));
    toast.ok("Tarea eliminada");
    onCambio();
  };

  const empezar = async (t: Tarea) => {
    const proyecto = proyectos.find((p) => p.id === t.proyecto_id) ?? null;
    const ok = await cron.iniciar({ proyecto, tareaId: t.id, descripcion: t.titulo });
    if (ok && t.estado === "pendiente") void mover(t.id, "en_curso", null);
  };

  const nombreProyecto = (id: string | null) => proyectos.find((p) => p.id === id)?.nombre ?? null;

  if (error && !tareas) return <ErrorBox message={error} />;
  if (!tareas) return <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>;

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditando("nueva")}>Nueva tarea</Button>
      </div>
      <ErrorBox message={error} />

      {tareas.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListTodo className="h-8 w-8" />}
            title="Aún no hay tareas"
            text="Crea tareas y muévelas entre Pendiente, En curso y Hecha."
            action={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditando("nueva")}>Crear tarea</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {COLUMNAS_TABLERO.map((estado, ci) => (
            <section
              key={estado}
              aria-label={`Columna ${ESTADO_TAREA_LABEL[estado]}`}
              onDragOver={(e) => { if (arrastrando) { e.preventDefault(); setSobre(estado); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre((s) => (s === estado ? null : s)); }}
              onDrop={(e) => { e.preventDefault(); soltar(estado, null); }}
              className={cn("glass rounded-3xl p-3 transition", sobre === estado && "ring-2 ring-orange-400/70")}
            >
              <header className="mb-3 flex items-center justify-between px-1">
                <h3 className={cn("text-sm font-semibold", COLOR_COLUMNA[estado])}>{ESTADO_TAREA_LABEL[estado]}</h3>
                <Badge tone="neutral">{porColumna[estado].length}</Badge>
              </header>
              <ul className="grid min-h-[3rem] gap-2">
                {porColumna[estado].map((t, i) => {
                  const vencida = t.vencimiento !== null && t.estado !== "hecha" && t.vencimiento < hoyISO();
                  const enMarcha = cron.abierto?.tarea_id === t.id;
                  return (
                    <li
                      key={t.id}
                      draggable
                      onDragStart={(e) => { setArrastrando(t.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.id); }}
                      onDragEnd={() => { setArrastrando(null); setSobre(null); }}
                      onDragOver={(e) => { if (arrastrando && arrastrando !== t.id) { e.preventDefault(); e.stopPropagation(); setSobre(estado); } }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const resto = porColumna[estado].filter((x) => x.id !== arrastrando);
                        soltar(estado, Math.max(0, resto.findIndex((x) => x.id === t.id)));
                      }}
                      className={cn("glass-card cursor-grab !p-3 active:cursor-grabbing", arrastrando === t.id && "opacity-40", enMarcha && "ring-2 ring-orange-400/60")}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className={cn("min-w-0 text-sm font-medium", t.estado === "hecha" && "line-through opacity-70")}>{t.titulo}</div>
                        <Badge tone={t.prioridad === 1 ? "bad" : t.prioridad === 2 ? "info" : "neutral"}>{PRIORIDAD_LABEL[t.prioridad] ?? t.prioridad}</Badge>
                      </div>
                      {t.descripcion && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.descripcion}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {!filtroProyecto && nombreProyecto(t.proyecto_id) && <span className="truncate">{nombreProyecto(t.proyecto_id)}</span>}
                        {t.vencimiento && <span className={cn("num", vencida && "text-red-300")}>{vencida ? "Vencida " : "Vence "}{fechaES(t.vencimiento)}</span>}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-1">
                        <div className="flex gap-1">
                          <IconButton label={`Mover «${t.titulo}» a la columna anterior`} className="h-8 w-8" disabled={ci === 0} onClick={() => mover(t.id, COLUMNAS_TABLERO[ci - 1], null)}>
                            <ChevronLeft className="h-4 w-4" />
                          </IconButton>
                          <IconButton label={`Mover «${t.titulo}» a la columna siguiente`} className="h-8 w-8" disabled={ci === COLUMNAS_TABLERO.length - 1} onClick={() => mover(t.id, COLUMNAS_TABLERO[ci + 1], null)}>
                            <ChevronRight className="h-4 w-4" />
                          </IconButton>
                        </div>
                        <div className="flex gap-1">
                          {t.estado !== "hecha" && (
                            <IconButton label={enMarcha ? "Cronómetro en marcha en esta tarea" : `Cronometrar «${t.titulo}»`} className="h-8 w-8" disabled={cron.abierto !== null || cron.cargando} onClick={() => empezar(t)}>
                              <Play className="h-4 w-4" />
                            </IconButton>
                          )}
                          <IconButton label={`Editar «${t.titulo}»`} className="h-8 w-8" onClick={() => setEditando(t)}><Pencil className="h-4 w-4" /></IconButton>
                          <IconButton label={`Eliminar «${t.titulo}»`} className="h-8 w-8" onClick={() => eliminar(t)}><Trash2 className="h-4 w-4" /></IconButton>
                        </div>
                      </div>
                      <span className="sr-only">{`Posición ${i + 1} de ${porColumna[estado].length}`}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <ModalTarea
        abierto={editando !== null}
        tarea={editando === "nueva" ? null : editando}
        proyectos={proyectos}
        proyectoInicial={filtroProyecto}
        onCerrar={() => setEditando(null)}
        onGuardado={() => { setRecarga((n) => n + 1); onCambio(); }}
      />
    </div>
  );
}

function ModalTarea({
  abierto, tarea, proyectos, proyectoInicial, onCerrar, onGuardado,
}: {
  abierto: boolean;
  tarea: Tarea | null;
  proyectos: Proyecto[];
  proyectoInicial: string | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [f, setF] = React.useState<FormTarea>({ titulo: "", descripcion: "", proyecto_id: "", prioridad: "2", vencimiento: "", estado: "pendiente" });
  const [intento, setIntento] = React.useState(false);
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!abierto) return;
    setF(tarea
      ? { titulo: tarea.titulo, descripcion: tarea.descripcion ?? "", proyecto_id: tarea.proyecto_id ?? "", prioridad: String(tarea.prioridad), vencimiento: tarea.vencimiento ?? "", estado: tarea.estado }
      : { titulo: "", descripcion: "", proyecto_id: proyectoInicial ?? "", prioridad: "2", vencimiento: "", estado: "pendiente" });
    setIntento(false);
    setError(null);
  }, [abierto, tarea, proyectoInicial]);

  const set = <K extends keyof FormTarea>(k: K, v: FormTarea[K]) => setF((x) => ({ ...x, [k]: v }));

  const guardar = async () => {
    setIntento(true);
    if (f.titulo.trim() === "") return;
    setGuardando(true);
    setError(null);
    const proyecto = proyectos.find((p) => p.id === f.proyecto_id);
    const fila = {
      titulo: f.titulo.trim(),
      descripcion: nulo(f.descripcion),
      proyecto_id: f.proyecto_id || null,
      tercero_id: proyecto?.tercero_id ?? null,
      prioridad: Number(f.prioridad),
      vencimiento: f.vencimiento || null,
      estado: f.estado,
    };
    const { error: e } = tarea
      ? await sb.from("tareas").update(fila).eq("id", tarea.id)
      : await sb.from("tareas").insert({ ...fila, empresa_id: empresa.id, orden: Date.now() / 1000 });
    setGuardando(false);
    if (e) return setError(errMsg(e));
    toast.ok(tarea ? "Tarea actualizada" : "Tarea creada");
    onGuardado();
    onCerrar();
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={tarea ? "Editar tarea" : "Nueva tarea"}
      footer={
        <>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={guardando} onClick={guardar}>{tarea ? "Guardar" : "Crear tarea"}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Título *" error={intento && f.titulo.trim() === "" ? "El título es obligatorio." : undefined} className="sm:col-span-2">
          <Input value={f.titulo} onChange={(e) => set("titulo", e.target.value)} autoFocus />
        </Field>
        <Field label="Proyecto">
          <Select value={f.proyecto_id} onChange={(e) => set("proyecto_id", e.target.value)}>
            <option value="">Sin proyecto</option>
            {proyectos.filter((p) => p.estado !== "cerrado" || p.id === f.proyecto_id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Select>
        </Field>
        <Field label="Estado">
          <Select value={f.estado} onChange={(e) => set("estado", e.target.value as EstadoTarea)}>
            {COLUMNAS_TABLERO.map((s) => <option key={s} value={s}>{ESTADO_TAREA_LABEL[s]}</option>)}
          </Select>
        </Field>
        <Field label="Prioridad">
          <Select value={f.prioridad} onChange={(e) => set("prioridad", e.target.value)}>
            {[1, 2, 3].map((p) => <option key={p} value={p}>{PRIORIDAD_LABEL[p]}</option>)}
          </Select>
        </Field>
        <Field label="Vencimiento">
          <Input type="date" value={f.vencimiento} onChange={(e) => set("vencimiento", e.target.value)} />
        </Field>
        <Field label="Descripción" className="sm:col-span-2">
          <Textarea value={f.descripcion} onChange={(e) => set("descripcion", e.target.value)} rows={3} />
        </Field>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Modal>
  );
}
