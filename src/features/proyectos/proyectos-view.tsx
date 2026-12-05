"use client";
import { SoloEscritura } from "@/components/solo-escritura";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { FolderKanban, Pencil, Plus } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, ErrorBox, PageHeader, Spinner, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { eur } from "@/lib/utils";
import { errMsg, traerTodo } from "@/features/panel/comun";
import { Cronometro, useCronometro } from "./cronometro";
import { ModalProyecto } from "./modal-proyecto";
import { Tablero } from "./tablero";
import dynamic from "next/dynamic";
// Pestaña «Tiempo» y modal de horas: se descargan al usarse.
const ModalHorasManuales = dynamic(() => import("./tab-tiempo").then((m) => m.ModalHorasManuales), { ssr: false });
const TabTiempo = dynamic(() => import("./tab-tiempo").then((m) => m.TabTiempo), { ssr: false });
import { duracion, ESTADO_PROYECTO_LABEL, type Proyecto, type TerceroMin } from "./tipos";

type Vista = "tablero" | "proyectos" | "tiempo";
type Horas = { total: number; sinFacturar: number };

/** Proyectos: cronómetro, tablero Kanban, listado de proyectos y horas facturables. */
export function ProyectosView() {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const params = useSearchParams();
  const [vista, setVista] = React.useState<Vista>("tablero");
  const [filtro, setFiltro] = React.useState<string | null>(params.get("proyecto"));
  const [proyectos, setProyectos] = React.useState<Proyecto[] | null>(null);
  const [clientes, setClientes] = React.useState<TerceroMin[]>([]);
  const [horas, setHoras] = React.useState<Record<string, Horas>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [version, setVersion] = React.useState(0);
  const [editando, setEditando] = React.useState<Proyecto | "nuevo" | null>(null);
  const [manual, setManual] = React.useState(false);
  const cambio = React.useCallback(() => setVersion((v) => v + 1), []);
  const cron = useCronometro(cambio);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [ps, ts, rs] = await Promise.all([
          traerTodo<Proyecto>((d, h) => sb.from("proyectos").select("*").eq("empresa_id", empresa.id).order("created_at", { ascending: false }).order("id").range(d, h)),
          traerTodo<TerceroMin & { tipo: string; activo: boolean }>((d, h) =>
            sb.from("terceros").select("id,nombre,condiciones_pago_dias,forma_pago,tipo,activo").eq("empresa_id", empresa.id).order("nombre").order("id").range(d, h)),
          traerTodo<{ proyecto_id: string | null; minutos: number | null; facturable: boolean; facturado_en_documento_id: string | null }>((d, h) =>
            sb.from("registros_tiempo").select("proyecto_id,minutos,facturable,facturado_en_documento_id").eq("empresa_id", empresa.id).not("fin", "is", null).order("id").range(d, h)),
        ]);
        if (!vivo) return;
        setProyectos(ps.map((p) => ({ ...p, horas_presupuestadas: p.horas_presupuestadas === null ? null : Number(p.horas_presupuestadas), tarifa_hora: p.tarifa_hora === null ? null : Number(p.tarifa_hora) })));
        setClientes(ts.filter((t) => t.activo && t.tipo !== "proveedor").map(({ id, nombre, condiciones_pago_dias, forma_pago }) => ({ id, nombre, condiciones_pago_dias, forma_pago })));
        const acc: Record<string, Horas> = {};
        for (const r of rs) {
          if (!r.proyecto_id) continue;
          const a = (acc[r.proyecto_id] ??= { total: 0, sinFacturar: 0 });
          const m = Number(r.minutos ?? 0);
          a.total += m;
          if (r.facturable && !r.facturado_en_documento_id) a.sinFacturar += m;
        }
        setHoras(acc);
        setError(null);
      } catch (e) {
        if (vivo) setError(errMsg(e));
      }
    })();
    return () => { vivo = false; };
  }, [sb, empresa.id, version]);

  const nombreCliente = (id: string | null) => clientes.find((c) => c.id === id)?.nombre ?? null;
  const abiertos = (proyectos ?? []).filter((p) => p.estado !== "cerrado");
  const proyectoFiltro = (proyectos ?? []).find((p) => p.id === filtro) ?? null;

  return (
    <div>
      <PageHeader
        title="Proyectos"
        subtitle="Tareas, control horario y facturación de horas"
        actions={<SoloEscritura><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditando("nuevo")}>Nuevo proyecto</Button></SoloEscritura>}
      />
      <ErrorBox message={error} />

      <Cronometro cron={cron} proyectos={proyectos ?? []} proyectoSugerido={filtro} onManual={() => setManual(true)} />

      {!proyectos && !error ? (
        <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>
      ) : proyectos ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <Tabs<Vista>
              value={vista}
              onChange={setVista}
              items={[{ id: "tablero", label: "Tablero" }, { id: "proyectos", label: "Proyectos", count: proyectos.length }, { id: "tiempo", label: "Tiempo" }]}
            />
          </div>

          {vista !== "proyectos" && abiertos.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar por proyecto">
              <Chip active={filtro === null} onClick={() => setFiltro(null)}>Todos</Chip>
              {abiertos.map((p) => <Chip key={p.id} active={filtro === p.id} onClick={() => setFiltro(p.id)}>{p.nombre}</Chip>)}
              {proyectoFiltro && proyectoFiltro.estado === "cerrado" && <Chip active onClick={() => undefined}>{proyectoFiltro.nombre}</Chip>}
            </div>
          )}

          {vista === "tablero" && <Tablero proyectos={proyectos} filtroProyecto={filtro} cron={cron} version={version} onCambio={cambio} />}
          {vista === "tiempo" && <TabTiempo proyectos={proyectos} clientes={clientes} filtroProyecto={filtro} version={version} onCambio={cambio} />}

          {vista === "proyectos" && (
            proyectos.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<FolderKanban className="h-8 w-8" />}
                  title="Aún no tienes proyectos"
                  text="Crea un proyecto para agrupar tareas, registrar horas y facturarlas a un cliente."
                  action={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditando("nuevo")}>Crear proyecto</Button>}
                />
              </Card>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {proyectos.map((p) => {
                  const h = horas[p.id] ?? { total: 0, sinFacturar: 0 };
                  const pct = p.horas_presupuestadas ? Math.min(100, Math.round((h.total / 60 / p.horas_presupuestadas) * 100)) : null;
                  const pasado = p.horas_presupuestadas !== null && h.total / 60 > p.horas_presupuestadas;
                  return (
                    <li key={p.id}>
                      <Card>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-base font-semibold">{p.nombre}</div>
                            <div className="truncate text-xs text-muted-foreground">{nombreCliente(p.tercero_id) ?? "Sin cliente"}</div>
                          </div>
                          <Badge tone={p.estado === "activo" ? "ok" : p.estado === "pausado" ? "warn" : "neutral"}>{ESTADO_PROYECTO_LABEL[p.estado]}</Badge>
                        </div>
                        {p.descripcion && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{p.descripcion}</p>}
                        <div className="mt-3">
                          <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                            <span className="num">{duracion(h.total)} registradas</span>
                            <span className="num">{p.horas_presupuestadas !== null ? `${p.horas_presupuestadas} h presupuestadas` : "Sin presupuesto"}</span>
                          </div>
                          {pct !== null && (
                            <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Horas consumidas de ${p.nombre}`}>
                              <div className={`h-full rounded-full ${pasado ? "bg-red-400" : "bg-orange-400"}`} style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                        <div className="num mt-2 text-xs text-muted-foreground">
                          {p.tarifa_hora !== null ? `${eur(p.tarifa_hora)}/h` : "Sin tarifa"} · {duracion(h.sinFacturar)} sin facturar
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button onClick={() => { setFiltro(p.id); setVista("tablero"); }}>Ver tablero</Button>
                          <Button onClick={() => { setFiltro(p.id); setVista("tiempo"); }}>Ver horas</Button>
                          <Button variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditando(p)}>Editar</Button>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )
          )}
        </>
      ) : null}

      <ModalProyecto
        abierto={editando !== null}
        proyecto={editando === "nuevo" ? null : editando}
        clientes={clientes}
        onCerrar={() => setEditando(null)}
        onGuardado={cambio}
      />
      <ModalHorasManuales abierto={manual} proyectos={proyectos ?? []} proyectoInicial={filtro} onCerrar={() => setManual(false)} onGuardado={cambio} />
    </div>
  );
}
