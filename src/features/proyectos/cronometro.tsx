"use client";
import * as React from "react";
import { Clock, Play, Plus, Square } from "lucide-react";
import { Button, Card, ErrorBox, Input, Select } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg } from "@/features/panel/comun";
import { duracion, minutosRegistro, reloj, type Proyecto, type RegistroTiempo } from "./tipos";

export type IniciarOpciones = { proyecto: Proyecto | null; tareaId?: string | null; descripcion?: string };

/**
 * Estado del cronómetro del usuario. Solo puede haber uno abierto (índice único en BD),
 * y se recupera al recargar buscando el registro con `fin` nulo.
 */
export function useCronometro(onCambio: () => void) {
  const sb = useSupabase();
  const toast = useToast();
  const { userId, empresa } = useEmpresa();
  const [abierto, setAbierto] = React.useState<RegistroTiempo | null>(null);
  const [cargando, setCargando] = React.useState(true);
  const [ocupado, setOcupado] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error: e } = await sb.from("registros_tiempo").select("*").eq("user_id", userId).is("fin", null).limit(1);
      if (!vivo) return;
      if (e) setError(errMsg(e));
      else setAbierto(((data ?? [])[0] as RegistroTiempo | undefined) ?? null);
      setCargando(false);
    })();
    return () => { vivo = false; };
  }, [sb, userId]);

  const iniciar = React.useCallback(async ({ proyecto, tareaId = null, descripcion = "" }: IniciarOpciones): Promise<boolean> => {
    setOcupado(true);
    setError(null);
    const { data, error: e } = await sb.from("registros_tiempo").insert({
      empresa_id: empresa.id,
      user_id: userId,
      proyecto_id: proyecto?.id ?? null,
      tercero_id: proyecto?.tercero_id ?? null,
      tarea_id: tareaId,
      descripcion: descripcion.trim() || null,
      inicio: new Date().toISOString(),
      facturable: true,
      tarifa_hora: proyecto?.tarifa_hora ?? null,
    }).select("*").single();
    setOcupado(false);
    if (e) {
      const msg = /tiempo_un_cronometro_uq|duplicate key/i.test(e.message) ? "Ya hay un cronómetro en marcha. Páralo antes de iniciar otro." : errMsg(e);
      setError(msg);
      toast.error(msg);
      return false;
    }
    setAbierto(data as RegistroTiempo);
    onCambio();
    return true;
  }, [sb, empresa.id, userId, toast, onCambio]);

  const detener = React.useCallback(async () => {
    if (!abierto) return;
    setOcupado(true);
    setError(null);
    const { data, error: e } = await sb.from("registros_tiempo").update({ fin: new Date().toISOString() }).eq("id", abierto.id).select("*").single();
    setOcupado(false);
    if (e) {
      setError(errMsg(e));
      return toast.error(errMsg(e));
    }
    const r = data as RegistroTiempo;
    toast.ok(`Tiempo registrado: ${duracion(minutosRegistro(r, Date.now()))}`);
    setAbierto(null);
    onCambio();
  }, [sb, abierto, toast, onCambio]);

  return { abierto, cargando, ocupado, error, iniciar, detener };
}

export type EstadoCronometro = ReturnType<typeof useCronometro>;

/** Barra del cronómetro: Start/Stop con proyecto y descripción, e hijo para añadir horas manuales. */
export function Cronometro({
  cron, proyectos, proyectoSugerido, onManual,
}: {
  cron: EstadoCronometro;
  proyectos: Proyecto[];
  proyectoSugerido: string | null;
  onManual: () => void;
}) {
  const [proyectoId, setProyectoId] = React.useState<string>("");
  const [descripcion, setDescripcion] = React.useState("");
  const [ahora, setAhora] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (proyectoSugerido) setProyectoId(proyectoSugerido);
  }, [proyectoSugerido]);

  React.useEffect(() => {
    if (!cron.abierto) return;
    setAhora(Date.now());
    const t = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [cron.abierto]);

  const activos = proyectos.filter((p) => p.estado === "activo");
  const enMarcha = cron.abierto;
  const proyectoEnMarcha = enMarcha ? proyectos.find((p) => p.id === enMarcha.proyecto_id) : undefined;

  return (
    <Card className="mb-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3 lg:min-w-[15rem]">
          <span className={`grid h-11 w-11 place-items-center rounded-2xl border border-white/15 ${enMarcha ? "bg-orange-500/25 text-orange-200" : "bg-white/5 text-muted-foreground"}`}>
            <Clock className="h-5 w-5" />
          </span>
          <div>
            <div className="num text-2xl font-semibold tabular-nums" aria-live="off" role="timer">
              {enMarcha ? reloj(ahora - Date.parse(enMarcha.inicio)) : "00:00:00"}
            </div>
            <div className="text-xs text-muted-foreground">
              {cron.cargando ? "Comprobando…" : enMarcha ? `En marcha${proyectoEnMarcha ? ` · ${proyectoEnMarcha.nombre}` : ""}` : "Cronómetro parado"}
            </div>
          </div>
        </div>

        {enMarcha ? (
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{enMarcha.descripcion ?? "Sin descripción"}</div>
            <Button variant="danger" icon={<Square className="h-4 w-4" />} loading={cron.ocupado} onClick={cron.detener}>Parar</Button>
          </div>
        ) : (
          <div className="grid flex-1 gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto_auto]">
            <Select value={proyectoId} onChange={(e) => setProyectoId(e.target.value)} aria-label="Proyecto del cronómetro" disabled={cron.cargando}>
              <option value="">Sin proyecto</option>
              {activos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </Select>
            <Input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="¿En qué trabajas?" aria-label="Descripción del trabajo" disabled={cron.cargando} />
            <Button
              variant="primary"
              icon={<Play className="h-4 w-4" />}
              loading={cron.ocupado}
              disabled={cron.cargando}
              onClick={async () => {
                const ok = await cron.iniciar({ proyecto: activos.find((p) => p.id === proyectoId) ?? null, descripcion });
                if (ok) setDescripcion("");
              }}
            >
              Iniciar
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={onManual}>Añadir horas</Button>
          </div>
        )}
      </div>
      {enMarcha && (
        <div className="mt-3 flex justify-end">
          <Button variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={onManual}>Añadir horas manuales</Button>
        </div>
      )}
      <div className="mt-2"><ErrorBox message={cron.error} /></div>
    </Card>
  );
}
