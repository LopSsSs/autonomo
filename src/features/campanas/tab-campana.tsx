"use client";
import * as React from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  MailCheck,
  MessageSquareReply,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  Panel,
  Select,
  Spinner,
  Stat,
} from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura, usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { TAMANO_GATE } from "@/lib/campanas/plantilla";
import {
  ETIQUETA_CAMPANA,
  ETIQUETA_ENVIO,
  trabajadorVivo,
  type AccionCampana,
  type Campana,
  type EnvioCampana,
  type EstadoTrabajador,
  type PlantillaCampana,
} from "@/lib/campanas/tipos";
import {
  cargarCampanas,
  cargarDetalleCampana,
  cargarEnviadosHoy,
  cargarTrabajador,
  cerrarCampana,
  cuentaAtras,
  ejecutarAccionCampana,
  esCampanaCerrada,
  fechaHoraMadrid,
  horaMadrid,
  leerCerradasLocales,
  MARCA_CERRADA,
  reanudarCampanaDetenida,
  restaurarCampana,
  tiempoRelativo,
  type ContadoresTabs,
  type ResumenEnvios,
} from "./datos";

type Props = {
  modoVista: "activas" | "cerradas";
  campanaId: string | null;
  onSeleccionarCampana: (id: string | null) => void;
  plantillas: readonly PlantillaCampana[];
  contadores: ContadoresTabs;
  claveRefresco: number;
  onRefrescarContadores: () => Promise<void>;
  onAbrirNueva: () => void;
  onCampanaCerrada: (nombre: string) => void;
  onCampanaRestaurada: (id: string, nombre: string) => void;
};

const INTERVALO_POLL_MS = 5_000;

export function TabCampana({
  modoVista,
  campanaId,
  onSeleccionarCampana,
  plantillas,
  contadores,
  claveRefresco,
  onRefrescarContadores,
  onAbrirNueva,
  onCampanaCerrada,
  onCampanaRestaurada,
}: Props) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();
  const esCerradas = modoVista === "cerradas";

  const [campanas, setCampanas] = React.useState<Campana[] | null>(null);
  const [envios, setEnvios] = React.useState<EnvioCampana[]>([]);
  const [resumen, setResumen] = React.useState<ResumenEnvios | null>(null);
  const [enviadosHoy, setEnviadosHoy] = React.useState<number>(0);
  const [trabajador, setTrabajador] = React.useState<EstadoTrabajador | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [ocupadoAccion, setOcupadoAccion] = React.useState<AccionCampana | "cerrar" | "cerrar_todas" | "restaurar" | null>(null);
  const [ocupadoEnvioId, setOcupadoEnvioId] = React.useState<string | null>(null);
  const [confirmarDetener, setConfirmarDetener] = React.useState(false);
  const [verCorreos, setVerCorreos] = React.useState(false);
  // Tope por hora mientras se edita (null = el guardado en la campaña).
  const [topeEdit, setTopeEdit] = React.useState<number | null>(null);
  const [guardandoTope, setGuardandoTope] = React.useState(false);
  const [topeGuardado, setTopeGuardado] = React.useState(false);
  const [ahora, setAhora] = React.useState<Date>(() => new Date());

  const enVueloRef = React.useRef(false);
  const pendienteRef = React.useRef(false);
  const epocaRef = React.useRef(0);
  const campanaIdRef = React.useRef(campanaId);
  campanaIdRef.current = campanaId;

  const recargar = React.useCallback(async (conContadores = false, forzar = false) => {
    if (enVueloRef.current) {
      if (forzar) pendienteRef.current = true;
      return;
    }
    enVueloRef.current = true;
    const epoca = ++epocaRef.current;
    try {
      const [todas, hoy, trab] = await Promise.all([
        cargarCampanas(sb, empresa.id),
        cargarEnviadosHoy(sb, empresa.id),
        cargarTrabajador(sb, empresa.id),
      ]);
      // Si mientras cargábamos se cerró o restauró una campaña, descartamos este resultado viejo.
      if (epoca !== epocaRef.current) return;

      const locales = leerCerradasLocales(empresa.id);
      const lista = todas.filter((c) => (esCerradas ? esCampanaCerrada(c, locales) : !esCampanaCerrada(c, locales)));
      setCampanas(lista);
      setEnviadosHoy(hoy);
      setTrabajador(trab);

      const actualId = campanaIdRef.current;
      const activa = lista.find((c) => c.id === actualId) ?? lista[0] ?? null;
      if (activa && activa.id !== actualId) {
        onSeleccionarCampana(activa.id);
      } else if (!activa && actualId !== null) {
        onSeleccionarCampana(null);
      }

      if (activa) {
        const det = await cargarDetalleCampana(sb, activa.id);
        if (epoca !== epocaRef.current) return;
        setEnvios(det.envios);
        setResumen(det.resumen);
      } else {
        setEnvios([]);
        setResumen(null);
      }

      if (conContadores) {
        await onRefrescarContadores();
      }
      setError(null);
    } catch (e: unknown) {
      if (epoca === epocaRef.current) setError(errMsg(e));
    } finally {
      enVueloRef.current = false;
      if (pendienteRef.current) {
        pendienteRef.current = false;
        void recargar(true, false);
      }
    }
  }, [sb, empresa.id, esCerradas, onSeleccionarCampana, onRefrescarContadores]);

  // Carga inicial y al cambiar la campaña seleccionada o la clave de refresco.
  React.useEffect(() => {
    void recargar(false, true);
  }, [recargar, campanaId, claveRefresco]);

  // Refresco automático cada 5 s SOLO mientras la pestaña del navegador está visible.
  React.useEffect(() => {
    let temporizador: number | null = null;
    const detener = () => {
      if (temporizador !== null) {
        window.clearInterval(temporizador);
        temporizador = null;
      }
    };
    const arrancar = () => {
      detener();
      if (document.visibilityState === "visible") {
        temporizador = window.setInterval(() => {
          if (document.visibilityState === "visible") {
            void recargar(true);
          }
        }, INTERVALO_POLL_MS);
      }
    };
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === "visible") {
        setAhora(new Date());
        void recargar(true);
        arrancar();
      } else {
        detener();
      }
    };
    arrancar();
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      detener();
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, [recargar]);

  // Reloj ligero de 1 s para la cuenta atrás del siguiente envío (solo cuando está visible).
  React.useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setAhora(new Date());
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const campana = React.useMemo(
    () => (campanas ?? []).find((c) => c.id === campanaId) ?? campanas?.[0] ?? null,
    [campanas, campanaId],
  );

  const plantillaNombre = React.useMemo(() => {
    if (!campana?.plantilla_id) return null;
    return plantillas.find((p) => p.id === campana.plantilla_id)?.nombre ?? null;
  }, [campana, plantillas]);

  // Ajusta el tope de envíos por hora de la campaña (1-500, límite seguro IONOS); el trabajador lo aplica al instante.
  const guardarTope = async (valorBruto: number) => {
    const valor = Math.max(1, Math.min(500, Math.round(valorBruto)));
    if (!campana || !puedeEscribir || !Number.isFinite(valor) || valor === campana.tope_hora) {
      setTopeEdit(null);
      return;
    }
    setGuardandoTope(true);
    setTopeGuardado(false);
    setError(null);
    try {
      const { error: errTope } = await sb.from("campanas").update({ tope_hora: valor }).eq("id", campana.id);
      if (errTope) throw new Error(errMsg(errTope));
      await recargar(true);
      setTopeGuardado(true);
      window.setTimeout(() => setTopeGuardado(false), 2500);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setGuardandoTope(false);
      setTopeEdit(null);
    }
  };

  const lanzarAccion = async (accion: AccionCampana) => {
    if (!campana || !puedeEscribir) return;
    setOcupadoAccion(accion);
    setError(null);
    try {
      if (accion === "reanudar" && campana.estado === "detenida") {
        await reanudarCampanaDetenida(sb, empresa.id, campana, resumen?.gateHechos ?? 0);
      } else {
        await ejecutarAccionCampana(sb, campana.id, accion);
      }
      setConfirmarDetener(false);
      await recargar(true, true);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupadoAccion(null);
    }
  };

  const lanzarCerrar = async () => {
    if (!campana || !puedeEscribir) return;
    setOcupadoAccion("cerrar");
    setError(null);
    try {
      const idCerrada = campana.id;
      const nombreCerrada = campana.nombre;
      epocaRef.current++;
      await cerrarCampana(sb, empresa.id, campana);
      setCampanas((prev) => (prev ?? []).filter((c) => c.id !== idCerrada));
      setEnvios([]);
      setResumen(null);
      onCampanaCerrada(nombreCerrada);
      await recargar(true, true);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupadoAccion(null);
    }
  };

  const terminadasAbiertas = React.useMemo(
    () => (campanas ?? []).filter((c) => c.estado === "terminada" || c.estado === "detenida"),
    [campanas],
  );

  const lanzarCerrarTodasTerminadas = async () => {
    if (!puedeEscribir || terminadasAbiertas.length === 0) return;
    setOcupadoAccion("cerrar_todas");
    setError(null);
    try {
      const idsCerrar = new Set(terminadasAbiertas.map((c) => c.id));
      epocaRef.current++;
      for (const c of terminadasAbiertas) {
        await cerrarCampana(sb, empresa.id, c);
      }
      setCampanas((prev) => (prev ?? []).filter((c) => !idsCerrar.has(c.id)));
      setEnvios([]);
      setResumen(null);
      onCampanaCerrada(`${terminadasAbiertas.length} campañas terminadas`);
      await recargar(true, true);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupadoAccion(null);
    }
  };

  const lanzarRestaurar = async () => {
    if (!campana || !puedeEscribir) return;
    setOcupadoAccion("restaurar");
    setError(null);
    try {
      const { id, nombre } = campana;
      epocaRef.current++;
      await restaurarCampana(sb, empresa.id, id);
      setCampanas((prev) => (prev ?? []).filter((c) => c.id !== id));
      setEnvios([]);
      setResumen(null);
      onCampanaRestaurada(id, nombre);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupadoAccion(null);
    }
  };

  const resolverIncierto = async (envio: EnvioCampana, salio: boolean) => {
    if (!puedeEscribir) return;
    setOcupadoEnvioId(envio.id);
    setError(null);
    try {
      const cambios = salio
        ? { estado: "enviado", enviado_at: envio.enviado_at ?? new Date().toISOString(), error: null }
        : { estado: "pendiente", error: null };
      const { error: errUpd } = await sb
        .from("campana_envios")
        .update(cambios)
        .eq("id", envio.id)
        .eq("empresa_id", empresa.id);
      if (errUpd) throw new Error(errMsg(errUpd));
      await recargar(false);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupadoEnvioId(null);
    }
  };

  const vivo = trabajadorVivo(trabajador, ahora);
  const faltan = vivo ? cuentaAtras(trabajador?.siguiente_envio_at, ahora) : null;
  const pct = resumen && resumen.total > 0 ? Math.min(100, Math.round((resumen.hechos / resumen.total) * 100)) : 0;
  const gateCompletados = Math.min(TAMANO_GATE, resumen?.gateHechos ?? 0);

  if (campanas === null && !error) {
    return (
      <div className="grid place-items-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert">
          <ErrorBox message={error} />
        </div>
      )}

      {campanas && campanas.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field
            label={esCerradas ? "Campaña cerrada en pantalla" : "Campaña activa en pantalla"}
            className="w-full max-w-md"
          >
            <Select
              value={campana?.id ?? ""}
              onChange={(e) => onSeleccionarCampana(e.target.value || null)}
            >
              {campanas.map((c) => (
                <option key={c.id} value={c.id}>
                  {esCerradas
                    ? `${c.nombre} · ${ETIQUETA_CAMPANA[c.estado].texto}`
                    : `${c.nombre} · ${ETIQUETA_CAMPANA[c.estado].texto} (${c.modo === "real" ? "Real" : "Simulación"})`}
                </option>
              ))}
            </Select>
          </Field>
          {!esCerradas && (
            <div className="flex flex-wrap items-center gap-3">
              {terminadasAbiertas.length > 1 && puedeEscribir && (
                <Button
                  icon={<Archive className="h-4 w-4" />}
                  loading={ocupadoAccion === "cerrar_todas"}
                  disabled={ocupadoAccion !== null}
                  onClick={() => void lanzarCerrarTodasTerminadas()}
                >
                  Cerrar todas las terminadas ({terminadasAbiertas.length})
                </Button>
              )}
              <span className="text-xs text-muted-foreground">
                Actualización automática cada 5 s mientras esta pestaña está visible.
              </span>
            </div>
          )}
        </div>
      )}

      {!esCerradas && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Enviados hoy"
            value={enviadosHoy}
            hint={`tope ${campana?.tope_hora ?? 500}/hora`}
            icon={<MailCheck className="h-4 w-4" />}
            tone="acento"
          />
          <Stat
            label="En cola"
            value={resumen?.pendientes ?? 0}
            hint={
              resumen && resumen.inciertos > 0
                ? `${resumen.inciertos} por revisar`
                : resumen && resumen.enviando > 0
                  ? "1 enviando ahora"
                  : campana
                    ? `de ${resumen?.total ?? 0} en esta campaña`
                    : "sin campaña"
            }
            icon={<Clock className="h-4 w-4" />}
          />
          <Stat
            label="Respuestas por contestar"
            value={contadores.respuestasPorContestar}
            hint={`${contadores.respuestasTotal} en total`}
            icon={<MessageSquareReply className="h-4 w-4" />}
            tone="ok"
          />
          <Stat
            label="Bajas"
            value={contadores.bajas}
            hint="nunca se vuelve a escribir"
            icon={<Ban className="h-4 w-4" />}
            tone="bad"
          />
        </div>
      )}

      {!campana ? (
        esCerradas ? (
          <Card>
            <EmptyState
              icon={<Archive className="h-8 w-8" />}
              title="Todavía no hay campañas cerradas"
              text="Cuando termine una campaña y pulses «Cerrar campaña», se guardará aquí con todo su historial y los correos enviados."
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <EmptyState
                icon={<Send className="h-8 w-8" />}
                title="No hay ninguna campaña activa"
                text="Pulsa «Nueva campaña» para importar un Excel o usar tus contactos, limpiarlos con IA y dejarla lista para empezar."
                action={
                  <SoloEscritura>
                    <Button variant="primary" icon={<Send className="h-4 w-4" />} onClick={onAbrirNueva}>
                      Nueva campaña
                    </Button>
                  </SoloEscritura>
                }
              />
            </Card>
            <TarjetaTrabajador trabajador={trabajador} vivo={vivo} faltan={faltan} ahora={ahora} modoCampana={null} />
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel className="lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{campana.nombre}</h2>
                  {!esCerradas && (
                    <Badge tone={campana.modo === "real" ? "warn" : "info"}>
                      {campana.modo === "real" ? "Real" : "Simulación"}
                    </Badge>
                  )}
                  <Badge tone={ETIQUETA_CAMPANA[campana.estado].tono}>
                    {campana.estado === "en_marcha" ? "● " : ""}
                    {ETIQUETA_CAMPANA[campana.estado].texto}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {plantillaNombre ? `Plantilla «${plantillaNombre}»` : `Asunto: «${campana.asunto}»`}
                  {esCerradas && (campana.cerrada_at || campana.terminada_at)
                    ? ` · cerrada el ${fechaHoraMadrid(campana.cerrada_at ?? campana.terminada_at)}`
                    : ""}
                  {!esCerradas && (campana.estado === "gate" || campana.estado === "en_marcha") && faltan
                    ? ` · siguiente envío en ${faltan}`
                    : ""}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {esCerradas ? (
                  <SoloEscritura>
                    <Button
                      variant="primary"
                      icon={<RotateCcw className="h-4 w-4" />}
                      loading={ocupadoAccion === "restaurar"}
                      disabled={ocupadoAccion !== null}
                      onClick={() => void lanzarRestaurar()}
                    >
                      Restaurar a activa
                    </Button>
                  </SoloEscritura>
                ) : (
                  <SoloEscritura>
                    {campana.estado === "borrador" && (
                      <Button
                        variant="primary"
                        icon={<Play className="h-4 w-4" />}
                        loading={ocupadoAccion === "iniciar"}
                        disabled={ocupadoAccion !== null}
                        onClick={() => void lanzarAccion("iniciar")}
                      >
                        Iniciar
                      </Button>
                    )}
                    {(campana.estado === "pausada" ||
                      (campana.estado === "detenida" && ((resumen?.quitados ?? 0) + (resumen?.pendientes ?? 0) > 0))) && (
                      <Button
                        variant="primary"
                        icon={<Play className="h-4 w-4" />}
                        loading={ocupadoAccion === "reanudar"}
                        disabled={ocupadoAccion !== null}
                        onClick={() => void lanzarAccion("reanudar")}
                      >
                        Reanudar
                      </Button>
                    )}
                    {campana.estado === "revision" && (
                      <Button
                        variant="primary"
                        icon={<Check className="h-4 w-4" />}
                        loading={ocupadoAccion === "aprobar"}
                        disabled={ocupadoAccion !== null}
                        onClick={() => void lanzarAccion("aprobar")}
                      >
                        Aprobar
                      </Button>
                    )}
                    {(campana.estado === "gate" || campana.estado === "revision" || campana.estado === "en_marcha") && (
                      <Button
                        icon={<Pause className="h-4 w-4" />}
                        loading={ocupadoAccion === "pausar"}
                        disabled={ocupadoAccion !== null}
                        onClick={() => void lanzarAccion("pausar")}
                      >
                        Pausar
                      </Button>
                    )}
                    {campana.estado !== "terminada" && campana.estado !== "detenida" && (
                      <Button
                        variant="danger"
                        icon={<Square className="h-3.5 w-3.5" />}
                        disabled={ocupadoAccion !== null}
                        onClick={() => setConfirmarDetener(true)}
                      >
                        Detener
                      </Button>
                    )}
                    {(campana.estado === "terminada" || campana.estado === "detenida" || campana.estado === "borrador" || campana.estado === "pausada") && (
                      <Button
                        variant={campana.estado === "terminada" || campana.estado === "detenida" ? "primary" : "glass"}
                        icon={<Archive className="h-4 w-4" />}
                        loading={ocupadoAccion === "cerrar"}
                        disabled={ocupadoAccion !== null}
                        onClick={() => void lanzarCerrar()}
                      >
                        Cerrar campaña
                      </Button>
                    )}
                  </SoloEscritura>
                )}
                {(resumen?.enviados ?? 0) + (resumen?.simulados ?? 0) > 0 && (
                  <Button icon={<MailCheck className="h-4 w-4" />} onClick={() => setVerCorreos(true)}>
                    Ver correos
                  </Button>
                )}
              </div>
            </div>

            {!esCerradas && campana.estado === "terminada" && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3.5 text-sm text-emerald-100">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" aria-hidden />
                  <div>
                    <div className="font-semibold">Campaña completada</div>
                    <p className="mt-0.5 text-emerald-100/90">
                      Ya han salido todos los correos de esta campaña. Pulsa «Cerrar campaña» para guardarla en «Campañas cerradas» y dejar despejada la vista para la siguiente.
                    </p>
                  </div>
                </div>
                <SoloEscritura>
                  <Button
                    variant="primary"
                    icon={<Archive className="h-4 w-4" />}
                    loading={ocupadoAccion === "cerrar"}
                    disabled={ocupadoAccion !== null}
                    onClick={() => void lanzarCerrar()}
                  >
                    Cerrar campaña
                  </Button>
                </SoloEscritura>
              </div>
            )}

            {campana.motivo_pausa && campana.motivo_pausa !== MARCA_CERRADA && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-2xl border border-orange-400/35 bg-orange-500/10 px-4 py-3 text-sm text-orange-100"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" aria-hidden />
                <div>
                  <span className="font-semibold">Motivo de pausa: </span>
                  <span>{campana.motivo_pausa}</span>
                </div>
              </div>
            )}

            {campana.estado === "revision" && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-400/35 bg-blue-500/10 px-4 py-3.5 text-sm text-blue-100">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-300" aria-hidden />
                  <div>
                    <div className="font-semibold">Revisión 10/10 pendiente</div>
                    <p className="mt-0.5 text-blue-100/90">
                      Revisa en tu buzón los 10 primeros y, si están bien, aprueba el ritmo continuo.
                    </p>
                  </div>
                </div>
                <SoloEscritura>
                  <Button
                    variant="primary"
                    icon={<Check className="h-4 w-4" />}
                    loading={ocupadoAccion === "aprobar"}
                    disabled={ocupadoAccion !== null}
                    onClick={() => void lanzarAccion("aprobar")}
                  >
                    Aprobar ritmo continuo
                  </Button>
                </SoloEscritura>
              </div>
            )}

            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Progreso</span>
              <span className="num">
                {resumen?.hechos ?? 0} / {resumen?.total ?? 0} ({pct}%)
              </span>
            </div>
            <div
              className="mb-2 h-2.5 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progreso de la campaña"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{ width: `${pct}%`, background: "var(--grad-primario)" }}
              />
            </div>

            {resumen && (
              <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {resumen.enviados > 0 && <span>Enviados: <strong className="num text-foreground">{resumen.enviados}</strong></span>}
                {resumen.simulados > 0 && <span>Simulados: <strong className="num text-foreground">{resumen.simulados}</strong></span>}
                <span>En cola: <strong className="num text-foreground">{resumen.pendientes}</strong></span>
                {resumen.errores > 0 && <span className="text-red-300">Errores/rebotes: <strong className="num">{resumen.errores}</strong></span>}
                {resumen.inciertos > 0 && <span className="text-orange-300">Inciertos: <strong className="num">{resumen.inciertos}</strong></span>}
                {resumen.bajas > 0 && <span>Bajas: <strong className="num">{resumen.bajas}</strong></span>}
                {resumen.quitados > 0 && <span>Quitados: <strong className="num">{resumen.quitados}</strong></span>}
              </div>
            )}

            {envios.length === 0 ? (
              <EmptyState
                title="Sin envíos en esta campaña"
                text="Esta campaña todavía no tiene filas en la cola."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="glass-table">
                  <thead>
                    <tr>
                      <th>Contacto</th>
                      <th className="hidden sm:table-cell">Correo</th>
                      <th>Estado</th>
                      <th className="hidden sm:table-cell">Hora</th>
                    </tr>
                  </thead>
                  <tbody>
                    {envios.map((e) => {
                      const info = ETIQUETA_ENVIO[e.estado];
                      const etiqueta = e.nombre && e.empresa_nombre
                        ? `${e.nombre} (${e.empresa_nombre})`
                        : e.nombre || e.empresa_nombre || e.email;
                      const ocupado = ocupadoEnvioId === e.id;
                      return (
                        <tr key={e.id}>
                          <td>
                            <div className="font-medium">{etiqueta}</div>
                            <div className="text-xs text-muted-foreground sm:hidden">{e.email}</div>
                            {e.error && (
                              <div className="mt-1 text-xs text-red-200/90">{e.error}</div>
                            )}
                            {e.estado === "incierto" && puedeEscribir && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                <Button
                                  className="!px-3 !py-1.5 !text-xs"
                                  icon={<Check className="h-3.5 w-3.5" />}
                                  loading={ocupado}
                                  disabled={ocupadoEnvioId !== null}
                                  onClick={() => void resolverIncierto(e, true)}
                                >
                                  Sí salió
                                </Button>
                                <Button
                                  variant="ghost"
                                  className="!px-3 !py-1.5 !text-xs"
                                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                                  disabled={ocupadoEnvioId !== null}
                                  onClick={() => void resolverIncierto(e, false)}
                                >
                                  No salió: a la cola
                                </Button>
                              </div>
                            )}
                          </td>
                          <td className="hidden text-muted-foreground sm:table-cell">{e.email}</td>
                          <td>
                            <Badge tone={info.tono}>{info.texto}</Badge>
                          </td>
                          <td className="num hidden text-muted-foreground sm:table-cell">
                            {horaMadrid(e.enviado_at ?? e.tomado_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {resumen && resumen.total > envios.length && (
                  <p className="mt-2 px-2 text-xs text-muted-foreground">
                    Mostrando los últimos {envios.length} envíos de {resumen.total} (todos los «incierto» aparecen arriba).
                  </p>
                )}
              </div>
            )}
          </Panel>

          <div className="grid content-start gap-4">
            {esCerradas ? (
              <Card>
                <div className="mb-2 flex items-center gap-2">
                  <Archive className="h-4 w-4 text-orange-300" aria-hidden />
                  <h3 className="font-semibold">Resumen histórico</h3>
                </div>
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  <li>
                    Creada: <span className="num text-foreground">{fechaHoraMadrid(campana.created_at)}</span>
                  </li>
                  {campana.iniciada_at && (
                    <li>
                      Iniciada: <span className="num text-foreground">{fechaHoraMadrid(campana.iniciada_at)}</span>
                    </li>
                  )}
                  {campana.terminada_at && (
                    <li>
                      Terminada: <span className="num text-foreground">{fechaHoraMadrid(campana.terminada_at)}</span>
                    </li>
                  )}
                  {campana.cerrada_at && (
                    <li>
                      Cerrada: <span className="num text-foreground">{fechaHoraMadrid(campana.cerrada_at)}</span>
                    </li>
                  )}
                </ul>
              </Card>
            ) : (
              <>
                <TarjetaTrabajador
                  trabajador={trabajador}
                  vivo={vivo}
                  faltan={faltan}
                  ahora={ahora}
                  modoCampana={campana.modo}
                />

                <Card>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-orange-300" aria-hidden />
                      <h3 className="font-semibold">Revisión 10/10</h3>
                    </div>
                    <span className="num text-xs text-muted-foreground">
                      {campana.gate_aprobado_at ? "10/10" : `${gateCompletados}/${TAMANO_GATE}`}
                    </span>
                  </div>
                  <p className="mb-3 text-sm text-muted-foreground">
                    {campana.gate_aprobado_at
                      ? "Los 10 primeros ya salieron y aprobaste el ritmo continuo."
                      : campana.estado === "revision"
                        ? "Revisa en tu buzón los 10 primeros y, si están bien, aprueba el ritmo continuo."
                        : campana.estado === "gate"
                          ? `Enviando el bloque inicial (${gateCompletados} de ${TAMANO_GATE}). Al llegar a 10 se detendrá para tu revisión.`
                          : "Al iniciar, enviará primero 10 correos y se detendrá hasta que los revises en tu buzón."}
                  </p>
                  <div className="flex gap-1" aria-hidden="true">
                    {Array.from({ length: TAMANO_GATE }, (_, i) => {
                      const lleno = campana.gate_aprobado_at !== null || i < gateCompletados;
                      const color = campana.gate_aprobado_at
                        ? "bg-emerald-400/80"
                        : campana.estado === "revision"
                          ? "bg-blue-400/80"
                          : lleno
                            ? "bg-orange-400/85"
                            : "bg-white/10";
                      return <span key={i} className={`h-2 flex-1 rounded-full ${color}`} />;
                    })}
                  </div>
                </Card>
              </>
            )}

            <Card>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-orange-300" aria-hidden />
                  <h3 className="font-semibold">Ritmo y modo</h3>
                </div>
                {!esCerradas && (
                  <Badge tone={campana.modo === "real" ? "warn" : "info"}>
                    {campana.modo === "real" ? "Real" : "Simulación"}
                  </Badge>
                )}
              </div>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>Pausa aleatoria de <span className="text-foreground">12-18 s</span></li>
                <li>
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      Máximo <span className="num text-foreground">{topeEdit ?? campana.tope_hora} por hora</span>
                    </span>
                    {topeGuardado && <span className="text-xs text-emerald-300">Guardado</span>}
                  </div>
                  {!esCerradas && campana.estado !== "terminada" && puedeEscribir && (
                    <div className="mt-1.5 space-y-1.5">
                      <input
                        type="range"
                        min={1}
                        max={500}
                        step={1}
                        value={topeEdit ?? campana.tope_hora}
                        disabled={guardandoTope}
                        onChange={(e) => setTopeEdit(Number(e.target.value))}
                        onPointerUp={(e) => void guardarTope(Number(e.currentTarget.value))}
                        onKeyUp={(e) => void guardarTope(Number(e.currentTarget.value))}
                        aria-label="Ajustar el tope de correos por hora"
                        className="h-8 w-full cursor-pointer accent-orange-500"
                      />
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={500}
                          value={topeEdit ?? campana.tope_hora}
                          disabled={guardandoTope}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (Number.isFinite(n)) setTopeEdit(Math.max(1, Math.min(500, Math.round(n))));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void guardarTope(topeEdit ?? campana.tope_hora);
                            }
                          }}
                          aria-label="Correos por hora"
                          className="!w-24 !py-1.5 !text-xs num"
                        />
                        <Button
                          className="!px-3 !py-1.5 !text-xs"
                          loading={guardandoTope}
                          disabled={topeEdit === null || topeEdit === campana.tope_hora}
                          onClick={() => void guardarTope(topeEdit ?? campana.tope_hora)}
                        >
                          Aplicar ritmo
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Límite seguro IONOS (<code>smtp.1und1.de</code>): máx. 500/h (recomendado ≤ 400/h para evitar bloqueos).
                      </p>
                    </div>
                  )}
                </li>
                <li>
                  Horario:{" "}
                  <span className="text-foreground">
                    {campana.horario_laboral ? "L-V, 9:00-14:00 y 16:00-19:30 (Madrid)" : "Sin restricción horaria"}
                  </span>
                </li>
                <li>
                  Reenvíos:{" "}
                  <span className="text-foreground">
                    {campana.permite_reenvio ? "Permitidos" : "Excluye ya enviados"}
                  </span>
                </li>
              </ul>
            </Card>
          </div>
        </div>
      )}

      {verCorreos && campana && (
        <ModalCorreosEnviados campanaId={campana.id} onClose={() => setVerCorreos(false)} />
      )}

      <Modal
        open={confirmarDetener}
        onClose={() => { if (!ocupadoAccion) setConfirmarDetener(false); }}
        title="Detener campaña"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={ocupadoAccion !== null} onClick={() => setConfirmarDetener(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              icon={<Square className="h-3.5 w-3.5" />}
              loading={ocupadoAccion === "detener"}
              onClick={() => void lanzarAccion("detener")}
            >
              Sí, detener
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Los envíos que sigan pendientes en <strong className="text-foreground">«{campana?.nombre}»</strong> quedarán parados en estado <strong>Quitado</strong>. Podrás reanudarla más adelante cuando quieras, o cerrarla para guardarla en «Campañas cerradas». El historial de lo ya enviado se conserva.
        </p>
      </Modal>
    </div>
  );
}

type CorreoEnviado = Pick<EnvioCampana, "id" | "email" | "nombre" | "empresa_nombre" | "asunto" | "cuerpo" | "enviado_at">;

/** Los correos que ya salieron en la campaña, con su texto tal y como se envió (solo lectura). */
function ModalCorreosEnviados({ campanaId, onClose }: { campanaId: string; onClose: () => void }) {
  const sb = useSupabase();
  const [correos, setCorreos] = React.useState<CorreoEnviado[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let vigente = true;
    void (async () => {
      const { data, error: err } = await sb
        .from("campana_envios")
        .select("id,email,nombre,empresa_nombre,asunto,cuerpo,enviado_at")
        .eq("campana_id", campanaId)
        .in("estado", ["enviado", "simulado"])
        .order("enviado_at", { ascending: false })
        .limit(100);
      if (!vigente) return;
      if (err) setError(errMsg(err));
      else setCorreos((data ?? []) as CorreoEnviado[]);
    })();
    return () => { vigente = false; };
  }, [sb, campanaId]);

  return (
    <Modal open onClose={onClose} title="Correos enviados">
      {error ? (
        <ErrorBox message={error} />
      ) : correos === null ? (
        <div className="grid place-items-center py-8">
          <Spinner className="h-6 w-6" />
        </div>
      ) : correos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no se ha enviado ningún correo.</p>
      ) : (
        <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          {correos.map((c, i) => (
            <details key={c.id} open={i === 0} className="rounded-2xl border border-white/10 bg-black/25 px-4 py-3">
              <summary className="cursor-pointer text-sm">
                <span className="font-semibold">{c.nombre || c.empresa_nombre || c.email}</span>
                <span className="block break-words text-xs text-muted-foreground">
                  {c.email} · {horaMadrid(c.enviado_at)}
                </span>
              </summary>
              <p className="mt-3 text-xs font-medium text-orange-200">{c.asunto}</p>
              <div className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{c.cuerpo}</div>
            </details>
          ))}
          {correos.length === 100 && (
            <p className="px-2 text-xs text-muted-foreground">Se muestran los 100 últimos.</p>
          )}
        </div>
      )}
    </Modal>
  );
}

function TarjetaTrabajador({
  trabajador,
  vivo,
  faltan,
  ahora,
  modoCampana,
}: {
  trabajador: EstadoTrabajador | null;
  vivo: boolean;
  faltan: string | null;
  ahora: Date;
  modoCampana: "real" | "simulacion" | null;
}) {
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-orange-300" aria-hidden />
          <h3 className="font-semibold">Trabajador</h3>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone={vivo ? "ok" : "bad"}>{vivo ? "● Vivo" : "Caído"}</Badge>
          {trabajador && (
            <Badge tone={trabajador.live ? "warn" : "info"}>
              {trabajador.live ? "Real" : "Simulación"}
            </Badge>
          )}
        </div>
      </div>

      {!trabajador ? (
        <p className="text-sm text-muted-foreground">
          Aún no se ha conectado ningún trabajador para esta empresa. Genera un token en la pestaña <strong>Ajustes</strong>.
        </p>
      ) : (
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          <li>
            Último latido: <span className="num text-foreground">{tiempoRelativo(trabajador.latido_at, ahora)}</span>
          </li>
          {trabajador.estado && (
            <li>
              Estado: <span className="text-foreground">{trabajador.estado}</span>
            </li>
          )}
          {faltan && (
            <li>
              Siguiente envío: <span className="num font-medium text-orange-200">{faltan}</span>
            </li>
          )}
          {trabajador.buzon_leido_at && (
            <li>
              Buzón leído: <span className="num text-foreground">{tiempoRelativo(trabajador.buzon_leido_at, ahora)}</span>
            </li>
          )}
          {trabajador.mensaje && (
            <li className="rounded-xl bg-black/25 px-3 py-2 text-xs text-foreground/90">
              {trabajador.mensaje}
            </li>
          )}
        </ul>
      )}

      {modoCampana === "real" && trabajador && !trabajador.live && (
        <p className="mt-3 rounded-xl border border-orange-400/30 bg-orange-500/10 px-3 py-2 text-xs text-orange-200">
          Doble cerrojo activo: la campaña está en modo <strong>Real</strong>, pero el trabajador está en <strong>Simulación</strong> (falta <code>LIVE_SEND=true</code>).
        </p>
      )}
    </Card>
  );
}
