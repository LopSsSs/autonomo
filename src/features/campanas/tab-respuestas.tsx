"use client";
import * as React from "react";
import {
  AlertTriangle,
  AtSign,
  Ban,
  Check,
  CheckCheck,
  Clock,
  MessageSquareReply,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  Select,
  Spinner,
  Textarea,
} from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura, usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import {
  MAX_PALABRAS_RESPUESTA,
  avisosEstilo,
  contarPalabras,
  emailValido,
  extraerCorreos,
  horaEnvioRespuesta,
  normalizarEmail,
  validarRespuesta,
} from "@/lib/campanas/plantilla";
import { ETIQUETA_CLASIFICACION, type Clasificacion } from "@/lib/campanas/tipos";
import {
  ETIQUETA_ESTADO_RESPUESTA,
  cargarBajas,
  cargarRespuestas,
  esBajaOAutomatica,
  esHoyMadrid,
  esPorContestar,
  esLeida,
  esContestada,
  fechaHoraMadrid,
  horaMadrid,
  registrarBajaManual,
  tiempoRelativo,
  type RespuestaConToma,
} from "./datos";

import { BloqueAdjuntosCliente } from "./bloque-adjuntos-cliente";

type FiltroResp = "por_contestar" | "leidas" | "contestadas" | "todas" | "bajas_auto";

const CLASIFICACIONES: readonly Clasificacion[] = ["interesado", "informacion", "baja", "automatico", "otro"];
const INTERVALO_POLL_MS = 5_000;

type Props = {
  claveRefresco: number;
  onRefrescarContadores: () => Promise<void>;
};

export function TabRespuestas({ claveRefresco, onRefrescarContadores }: Props) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();

  const [respuestas, setRespuestas] = React.useState<RespuestaConToma[] | null>(null);
  const [bajasSet, setBajasSet] = React.useState<Set<string>>(() => new Set());
  const [filtro, setFiltro] = React.useState<FiltroResp>("por_contestar");
  const [seleccionadaId, setSeleccionadaId] = React.useState<string | null>(null);
  const [panelAbierto, setPanelAbierto] = React.useState(false);
  // «Responder al correo nuevo»: la respuesta sale a otra dirección (la que el cliente indica en su mensaje).
  const [modoOtro, setModoOtro] = React.useState<Record<string, boolean>>({});
  const [destinosOtro, setDestinosOtro] = React.useState<Record<string, string>>({});

  const [borradores, setBorradores] = React.useState<Record<string, string>>({});
  const editadosRef = React.useRef<Record<string, boolean>>({});

  const [ocupado, setOcupado] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);

  const [bajaAbierta, setBajaAbierta] = React.useState(false);
  const [motivoBaja, setMotivoBaja] = React.useState("");

  const recargar = React.useCallback(async () => {
    try {
      const [rs, bs] = await Promise.all([
        cargarRespuestas(sb, empresa.id),
        cargarBajas(sb, empresa.id),
      ]);
      setRespuestas(rs);
      setBajasSet(new Set(bs.map((b) => normalizarEmail(b.email))));
      setBorradores((prev) => {
        const sig = { ...prev };
        for (const r of rs) {
          if (!editadosRef.current[r.id]) {
            const base = r.aprobada_texto ?? r.propuesta ?? "";
            if (base || !(r.id in sig)) sig[r.id] = base;
          }
        }
        return sig;
      });
      setError(null);
    } catch (e: unknown) {
      setError(errMsg(e));
    }
  }, [sb, empresa.id]);

  React.useEffect(() => {
    void recargar();
  }, [recargar, claveRefresco]);

  // Refresco automático cada 5 s si hay alguna propuesta pedida o respuesta programada pendiente (solo visible).
  const hayPendienteTrabajador = React.useMemo(
    () =>
      (respuestas ?? []).some(
        (r) =>
          r.propuesta_estado === "pedida" ||
          (r.aprobada_texto !== null && r.enviada_at === null && r.envio_error === null),
      ),
    [respuestas],
  );

  React.useEffect(() => {
    if (!hayPendienteTrabajador) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void recargar();
      }
    }, INTERVALO_POLL_MS);
    return () => window.clearInterval(id);
  }, [hayPendienteTrabajador, recargar]);

  const cuentas = React.useMemo(() => {
    const lista = respuestas ?? [];
    return {
      porContestar: lista.filter(esPorContestar).length,
      leidas: lista.filter(esLeida).length,
      contestadas: lista.filter(esContestada).length,
      todas: lista.length,
      bajasAuto: lista.filter(esBajaOAutomatica).length,
    };
  }, [respuestas]);

  const visibles = React.useMemo(() => {
    const lista = respuestas ?? [];
    if (filtro === "por_contestar") return lista.filter(esPorContestar);
    if (filtro === "leidas") return lista.filter(esLeida);
    if (filtro === "contestadas") return lista.filter(esContestada);
    if (filtro === "bajas_auto") return lista.filter(esBajaOAutomatica);
    return lista;
  }, [respuestas, filtro]);

  // El detalle solo existe si se pulsa un correo (no se abre el primero solo). Se busca entre todas: aunque al
  // contestarlo salga del filtro «Por contestar», la pestaña sigue abierta hasta que se cierre con la X.
  const seleccionada = React.useMemo(
    () => (panelAbierto ? ((respuestas ?? []).find((r) => r.id === seleccionadaId) ?? null) : null),
    [respuestas, seleccionadaId, panelAbierto],
  );

  const usaOtro = seleccionada ? (modoOtro[seleccionada.id] ?? Boolean(seleccionada.responder_a)) : false;
  const destinoOtro = seleccionada ? (destinosOtro[seleccionada.id] ?? seleccionada.responder_a ?? "") : "";
  const destinoOtroNorm = normalizarEmail(destinoOtro);
  const destinoOtroValido = emailValido(destinoOtroNorm);
  const correosDelMensaje = React.useMemo(
    () => (seleccionada ? extraerCorreos(seleccionada.texto, [seleccionada.de_email]) : []),
    [seleccionada],
  );

  const textoActual = seleccionada ? (borradores[seleccionada.id] ?? seleccionada.aprobada_texto ?? seleccionada.propuesta ?? "") : "";
  const problemas = React.useMemo(() => validarRespuesta(textoActual), [textoActual]);
  const avisos = React.useMemo(() => avisosEstilo(textoActual), [textoActual]);
  const palabras = React.useMemo(() => contarPalabras(textoActual), [textoActual]);

  const actualizarRespuesta = async (
    id: string,
    accion: string,
    cambios: Record<string, unknown>,
    mensajeOk?: string,
  ) => {
    if (!puedeEscribir) return;
    setOcupado(accion);
    setError(null);
    setAviso(null);
    try {
      const { error: errUpd } = await sb
        .from("campana_respuestas")
        .update(cambios)
        .eq("id", id)
        .eq("empresa_id", empresa.id);
      if (errUpd) throw new Error(errMsg(errUpd));
      if (mensajeOk) setAviso(mensajeOk);
      await Promise.all([recargar(), onRefrescarContadores()]);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupado(null);
    }
  };

  const pedirPropuesta = async (r: RespuestaConToma) => {
    editadosRef.current[r.id] = false;
    await actualizarRespuesta(
      r.id,
      "propuesta",
      { propuesta_estado: "pedida", propuesta_error: null },
      "Propuesta solicitada al trabajador.",
    );
  };

  const aprobarYEnviar = async (r: RespuestaConToma) => {
    if (problemas.length > 0) return;
    if (usaOtro && !destinoOtroValido) return;
    const hora = horaEnvioRespuesta(new Date());
    await actualizarRespuesta(
      r.id,
      "aprobar",
      {
        aprobada_texto: textoActual.trim(),
        envio_programado_at: hora.toISOString(),
        envio_error: null,
        responder_a: usaOtro ? destinoOtroNorm : null,
      },
      `Respuesta aprobada. Sale a las ${horaMadrid(hora.toISOString())}${esHoyMadrid(hora.toISOString()) ? "" : " (mañana)"}.`,
    );
  };

  const cancelarEnvio = async (r: RespuestaConToma) => {
    if (r.envio_tomado_at !== null) return;
    await actualizarRespuesta(
      r.id,
      "cancelar",
      { aprobada_texto: null, envio_programado_at: null, envio_error: null },
      "Envío programado cancelado.",
    );
  };

  const reintentarEnvio = async (r: RespuestaConToma) => {
    const cambios: Record<string, unknown> = { envio_error: null, envio_tomado_at: null };
    if (!r.envio_programado_at) {
      cambios.envio_programado_at = horaEnvioRespuesta(new Date()).toISOString();
    }
    await actualizarRespuesta(r.id, "reintentar", cambios, "Envío devuelto a la cola del trabajador.");
  };

  // «Reintentar al correo nuevo»: primero pide la dirección (propone la del mensaje); con una válida, reencola el envío a ella.
  const reintentarAlNuevo = async (r: RespuestaConToma) => {
    if (!usaOtro) {
      setModoOtro((p) => ({ ...p, [r.id]: true }));
      if (!(r.id in destinosOtro) && !r.responder_a && correosDelMensaje[0]) {
        setDestinosOtro((p) => ({ ...p, [r.id]: correosDelMensaje[0] }));
      }
      return;
    }
    if (!destinoOtroValido || bajasSet.has(destinoOtroNorm)) return;
    await actualizarRespuesta(
      r.id,
      "reintentar_nuevo",
      {
        responder_a: destinoOtroNorm,
        envio_error: null,
        envio_tomado_at: null,
        envio_programado_at: horaEnvioRespuesta(new Date()).toISOString(),
      },
      `Envío devuelto a la cola, ahora hacia ${destinoOtroNorm}.`,
    );
  };

  const darDeBaja = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!seleccionada || !puedeEscribir) return;
    setOcupado("baja");
    setError(null);
    setAviso(null);
    try {
      await registrarBajaManual(sb, empresa.id, seleccionada.de_email, motivoBaja || "Baja desde Respuestas");
      const cambios: Record<string, unknown> = { clasificacion: "baja", estado: "descartada" };
      if (seleccionada.envio_tomado_at === null && !seleccionada.enviada_at) {
        cambios.aprobada_texto = null;
        cambios.envio_programado_at = null;
      }
      const { error: errUpd } = await sb
        .from("campana_respuestas")
        .update(cambios)
        .eq("id", seleccionada.id)
        .eq("empresa_id", empresa.id);
      if (errUpd) throw new Error(errMsg(errUpd));
      setBajaAbierta(false);
      setMotivoBaja("");
      setAviso(`${normalizarEmail(seleccionada.de_email)} añadido a la lista de bajas.`);
      await Promise.all([recargar(), onRefrescarContadores()]);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setOcupado(null);
    }
  };

  if (respuestas === null && !error) {
    return (
      <div className="grid place-items-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  const remitenteEsBaja = seleccionada ? bajasSet.has(normalizarEmail(seleccionada.de_email)) : false;
  const programada = Boolean(
    seleccionada &&
    seleccionada.aprobada_texto &&
    seleccionada.envio_programado_at &&
    !seleccionada.enviada_at &&
    !seleccionada.envio_error,
  );
  const errorEsIncierto = Boolean(seleccionada?.envio_error && /incierto/i.test(seleccionada.envio_error));

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert">
          <ErrorBox message={error} />
        </div>
      )}
      {aviso && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
          <span>{aviso}</span>
          <Button variant="ghost" className="!px-2 !py-1 !text-xs" onClick={() => setAviso(null)}>Ocultar</Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Chip active={filtro === "por_contestar"} onClick={() => setFiltro("por_contestar")}>
          Por contestar · {cuentas.porContestar}
        </Chip>
        <Chip active={filtro === "leidas"} onClick={() => setFiltro("leidas")}>
          Leídas · {cuentas.leidas}
        </Chip>
        <Chip active={filtro === "contestadas"} onClick={() => setFiltro("contestadas")}>
          Contestadas · {cuentas.contestadas}
        </Chip>
        <Chip active={filtro === "todas"} onClick={() => setFiltro("todas")}>
          Todas · {cuentas.todas}
        </Chip>
        <Chip active={filtro === "bajas_auto"} onClick={() => setFiltro("bajas_auto")}>
          Bajas y automáticas · {cuentas.bajasAuto}
        </Chip>
      </div>

      {visibles.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessageSquareReply className="h-8 w-8" />}
            title={cuentas.todas === 0 ? "Aún no hay respuestas registradas" : "Nada en este filtro"}
            text={
              cuentas.todas === 0
                ? "El trabajador revisa el buzón IMAP cada 10 minutos y trae aquí únicamente las respuestas a tus campañas."
                : "Cambia de filtro para ver otras respuestas."
            }
          />
        </Card>
      ) : (
        <div>
          <ul className="grid min-w-0 grid-cols-1 content-start gap-3 lg:grid-cols-2">
            {visibles.map((r) => {
              const activa = seleccionada?.id === r.id;
              const etClas = ETIQUETA_CLASIFICACION[r.clasificacion];
              const etEst = ETIQUETA_ESTADO_RESPUESTA[r.estado];
              const prog = r.aprobada_texto && r.envio_programado_at && !r.enviada_at && !r.envio_error;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSeleccionadaId(r.id);
                      setPanelAbierto(true);
                    }}
                    aria-current={activa ? "true" : undefined}
                    className={`glass-card block w-full text-left transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400 ${activa ? "ring-1 ring-orange-300/60" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{r.de_nombre || r.de_email}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {r.de_email} · {tiempoRelativo(r.fecha ?? r.created_at)}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        <Badge tone={etClas.tono}>{etClas.texto}</Badge>
                        {r.estado !== "por_contestar" && <Badge tone={etEst.tono}>{etEst.texto}</Badge>}
                      </div>
                    </div>
                    {r.asunto && <div className="mt-1.5 truncate text-xs font-medium text-foreground/90">{r.asunto}</div>}
                    <p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{r.texto || "(Sin texto)"}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.propuesta_estado === "pedida" && <Badge tone="warn">IA escribiendo…</Badge>}
                      {r.propuesta_estado === "lista" && !r.aprobada_texto && !r.enviada_at && (
                        <Badge tone="info">Propuesta lista</Badge>
                      )}
                      {prog && (
                        <Badge tone="warn">Sale a las {horaMadrid(r.envio_programado_at)}</Badge>
                      )}
                      {r.envio_error && <Badge tone="bad">Error de envío</Badge>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {seleccionada && (
            <Modal
              open
              desplegable
              size="lg"
              title={seleccionada.de_nombre || seleccionada.de_email}
              onClose={() => { if (!bajaAbierta) setPanelAbierto(false); }}
            >
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">
                    {seleccionada.de_email} · {fechaHoraMadrid(seleccionada.fecha ?? seleccionada.created_at)}
                  </p>
                  {seleccionada.asunto && (
                    <p className="mt-1 text-xs font-medium text-orange-200">{seleccionada.asunto}</p>
                  )}
                </div>
                <Badge tone={ETIQUETA_ESTADO_RESPUESTA[seleccionada.estado].tono}>
                  {ETIQUETA_ESTADO_RESPUESTA[seleccionada.estado].texto}
                </Badge>
              </div>

              <div className="max-h-64 overflow-y-auto rounded-2xl border border-white/10 bg-black/25 p-4 text-sm leading-relaxed">
                <div className="whitespace-pre-wrap break-words">{seleccionada.texto || "(Sin contenido)"}</div>
              </div>

              <BloqueAdjuntosCliente respuesta={seleccionada} />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Clasificación">
                  <Select
                    value={seleccionada.clasificacion}
                    disabled={!puedeEscribir || ocupado !== null}
                    onChange={(e) =>
                      void actualizarRespuesta(seleccionada.id, "clasificacion", {
                        clasificacion: e.target.value as Clasificacion,
                      })
                    }
                  >
                    {CLASIFICACIONES.map((cl) => (
                      <option key={cl} value={cl}>{ETIQUETA_CLASIFICACION[cl].texto}</option>
                    ))}
                  </Select>
                </Field>
                <div className="flex items-end">
                  <SoloEscritura>
                    <Button
                      className="w-full"
                      icon={<Sparkles className="h-4 w-4" />}
                      loading={ocupado === "propuesta"}
                      disabled={
                        ocupado !== null ||
                        seleccionada.propuesta_estado === "pedida" ||
                        seleccionada.enviada_at !== null ||
                        remitenteEsBaja
                      }
                      onClick={() => void pedirPropuesta(seleccionada)}
                    >
                      Pedir propuesta a la IA
                    </Button>
                  </SoloEscritura>
                </div>
              </div>

              {remitenteEsBaja && (
                <div role="alert" className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                  Esta dirección está en la lista de bajas (LSSI/RGPD). No se le puede enviar respuesta.
                </div>
              )}

              {seleccionada.propuesta_estado === "pedida" && (
                <div className="flex items-center gap-2 rounded-2xl border border-orange-400/30 bg-orange-500/10 px-4 py-3 text-sm text-orange-100">
                  <Spinner className="h-4 w-4 text-orange-300" />
                  <span>La está escribiendo el trabajador…</span>
                </div>
              )}

              {seleccionada.propuesta_estado === "error" && seleccionada.propuesta_error && (
                <div role="alert">
                  <ErrorBox message={`Error al generar propuesta: ${seleccionada.propuesta_error}`} />
                </div>
              )}

              {seleccionada.envio_error && (
                <div className="space-y-2 rounded-2xl border border-red-400/35 bg-red-500/10 p-4">
                  <div role="alert" className="text-sm text-red-200">
                    <strong>Error al enviar: </strong>
                    {seleccionada.envio_error}
                  </div>
                  {errorEsIncierto && (
                    <div className="flex items-start gap-2 rounded-xl border border-orange-400/35 bg-orange-500/15 px-3 py-2 text-xs text-orange-100">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" aria-hidden />
                      <span>
                        Aviso «Incierto»: el trabajador se cortó durante el envío. Comprueba primero en tu buzón de Enviados de IONOS que no salió ya antes de pulsar «Reintentar».
                      </span>
                    </div>
                  )}
                  <SoloEscritura>
                    <Button
                      icon={<RotateCcw className="h-4 w-4" />}
                      loading={ocupado === "reintentar"}
                      disabled={ocupado !== null}
                      onClick={() => void reintentarEnvio(seleccionada)}
                    >
                      Reintentar
                    </Button>
                    <Button
                      className="ml-2"
                      icon={<AtSign className="h-4 w-4" />}
                      loading={ocupado === "reintentar_nuevo"}
                      disabled={ocupado !== null || (usaOtro && (!destinoOtroValido || bajasSet.has(destinoOtroNorm)))}
                      onClick={() => void reintentarAlNuevo(seleccionada)}
                    >
                      {usaOtro ? "Reintentar al correo nuevo" : "Reintentar al correo nuevo…"}
                    </Button>
                  </SoloEscritura>
                </div>
              )}

              {programada && seleccionada.envio_programado_at && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-400/35 bg-orange-500/10 px-4 py-3 text-sm text-orange-100">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-orange-300" aria-hidden />
                    <span>
                      Sale a las <strong className="num">{horaMadrid(seleccionada.envio_programado_at)}</strong>
                      {esHoyMadrid(seleccionada.envio_programado_at) ? "" : " (mañana, horario 8:30-21:00)"}
                      {seleccionada.responder_a && <> a <strong>{seleccionada.responder_a}</strong></>}
                    </span>
                  </div>
                  {seleccionada.envio_tomado_at === null ? (
                    <SoloEscritura>
                      <Button
                        variant="ghost"
                        className="!px-3 !py-1.5 !text-xs"
                        loading={ocupado === "cancelar"}
                        disabled={ocupado !== null}
                        onClick={() => void cancelarEnvio(seleccionada)}
                      >
                        Cancelar
                      </Button>
                    </SoloEscritura>
                  ) : (
                    <span className="text-xs text-orange-200">El trabajador ya la está enviando…</span>
                  )}
                </div>
              )}

              {seleccionada.enviada_at && (
                <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
                  Enviada el <strong className="num">{fechaHoraMadrid(seleccionada.enviada_at)}</strong>.
                </div>
              )}

              {!seleccionada.enviada_at && !programada && (
                <SoloEscritura>
                  <div className="space-y-2 rounded-2xl border border-white/10 bg-black/20 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant={usaOtro ? "primary" : "ghost"}
                        className="!px-3 !py-1.5 !text-xs"
                        icon={<AtSign className="h-4 w-4" />}
                        aria-pressed={usaOtro}
                        onClick={() => {
                          const id = seleccionada.id;
                          const activar = !usaOtro;
                          setModoOtro((p) => ({ ...p, [id]: activar }));
                          if (activar && !(id in destinosOtro) && !seleccionada.responder_a && correosDelMensaje[0]) {
                            setDestinosOtro((p) => ({ ...p, [id]: correosDelMensaje[0] }));
                          }
                        }}
                      >
                        Responder al correo nuevo
                      </Button>
                      {!usaOtro && correosDelMensaje.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          En el mensaje aparece: {correosDelMensaje.slice(0, 2).join(", ")}
                        </span>
                      )}
                    </div>
                    {usaOtro && (
                      <div className="space-y-2">
                        <Field
                          label="La respuesta saldrá a esta dirección (no al remitente)"
                          hint={
                            destinoOtro && !destinoOtroValido
                              ? "Escribe un correo válido, por ejemplo equipo@empresa.com."
                              : "Se envía como correo nuevo, no como respuesta encadenada."
                          }
                        >
                          <Input
                            type="email"
                            inputMode="email"
                            autoComplete="off"
                            value={destinoOtro}
                            placeholder="correo@empresa.com"
                            maxLength={254}
                            onChange={(e) => {
                              const id = seleccionada.id;
                              const val = e.target.value;
                              setDestinosOtro((p) => ({ ...p, [id]: val }));
                            }}
                          />
                        </Field>
                        {correosDelMensaje.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {correosDelMensaje.map((c) => (
                              <Chip
                                key={c}
                                active={normalizarEmail(destinoOtro) === c}
                                onClick={() => setDestinosOtro((p) => ({ ...p, [seleccionada.id]: c }))}
                              >
                                {c}
                              </Chip>
                            ))}
                          </div>
                        )}
                        {destinoOtroValido && bajasSet.has(destinoOtroNorm) && (
                          <div role="alert" className="text-xs text-red-200">Esa dirección está en la lista de bajas: no se le enviará.</div>
                        )}
                      </div>
                    )}
                  </div>
                </SoloEscritura>
              )}

              <Field
                label="Propuesta de respuesta (cero precios · texto plano)"
                hint={`${palabras} / ${MAX_PALABRAS_RESPUESTA} palabras · Al aprobar sale a los 2-5 min (entre 8:30 y 21:00, hora de Madrid).`}
              >
                <Textarea
                  rows={6}
                  value={textoActual}
                  readOnly={!puedeEscribir || seleccionada.enviada_at !== null || programada}
                  onChange={(e) => {
                    const id = seleccionada.id;
                    const val = e.target.value;
                    setBorradores((prev) => ({ ...prev, [id]: val }));
                    editadosRef.current[id] = true;
                  }}
                  placeholder="Pulsa «Pedir propuesta a la IA» o escribe aquí tu respuesta…"
                  maxLength={6000}
                />
              </Field>

              {!seleccionada.enviada_at && textoActual.trim().length > 0 && problemas.length > 0 && (
                <div role="alert" className="rounded-2xl border border-red-400/35 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                  <div className="mb-1 font-semibold">No se puede enviar todavía:</div>
                  <ul className="list-disc space-y-1 pl-4">
                    {problemas.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              {!seleccionada.enviada_at && avisos.length > 0 && (
                <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
                  <div className="mb-1 font-semibold">Avisos de estilo (no bloquean el envío):</div>
                  <ul className="list-disc space-y-1 pl-4">
                    {avisos.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              <SoloEscritura>
                <div className="flex flex-wrap gap-2 pt-1">
                  {!seleccionada.enviada_at && !programada && (
                    <Button
                      variant="primary"
                      icon={<Check className="h-4 w-4" />}
                      loading={ocupado === "aprobar"}
                      disabled={
                        ocupado !== null ||
                        problemas.length > 0 ||
                        remitenteEsBaja ||
                        (usaOtro && (!destinoOtroValido || bajasSet.has(destinoOtroNorm)))
                      }
                      onClick={() => void aprobarYEnviar(seleccionada)}
                    >
                      Aprobar y enviar
                    </Button>
                  )}
                  {seleccionada.estado !== "contestada" && (
                    <Button
                      icon={<CheckCheck className="h-4 w-4" />}
                      loading={ocupado === "contestada"}
                      disabled={ocupado !== null}
                      onClick={() =>
                        void actualizarRespuesta(seleccionada.id, "contestada", { estado: "contestada" }, "Marcada como contestada.")
                      }
                    >
                      Marcar como contestada
                    </Button>
                  )}
                  {seleccionada.estado !== "descartada" && !seleccionada.enviada_at && (
                    <Button
                      variant="ghost"
                      icon={<X className="h-4 w-4" />}
                      loading={ocupado === "descartada"}
                      disabled={ocupado !== null}
                      onClick={() =>
                        void actualizarRespuesta(seleccionada.id, "descartada", { estado: "descartada" }, "Respuesta descartada.")
                      }
                    >
                      Descartar
                    </Button>
                  )}
                  {!remitenteEsBaja && (
                    <Button
                      variant="danger"
                      icon={<Ban className="h-4 w-4" />}
                      disabled={ocupado !== null}
                      onClick={() => {
                        setMotivoBaja("Solicitó baja por respuesta");
                        setBajaAbierta(true);
                      }}
                    >
                      Dar de baja
                    </Button>
                  )}
                </div>
              </SoloEscritura>
            </div>
            </Modal>
          )}
        </div>
      )}

      <Modal
        open={bajaAbierta}
        onClose={() => { if (ocupado !== "baja") setBajaAbierta(false); }}
        title="Dar de baja al remitente"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={ocupado === "baja"} onClick={() => setBajaAbierta(false)}>Cancelar</Button>
            <Button
              variant="danger"
              icon={<Ban className="h-4 w-4" />}
              loading={ocupado === "baja"}
              onClick={(e) => void darDeBaja(e)}
            >
              Confirmar baja
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void darDeBaja(e)} className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Se añadirá <strong className="text-foreground">{seleccionada?.de_email}</strong> a la lista de bajas permanente (LSSI/RGPD) y se clasificará esta respuesta como <strong>Baja</strong>.
          </p>
          <Field label="Motivo">
            <Input
              value={motivoBaja}
              onChange={(e) => setMotivoBaja(e.target.value)}
              maxLength={300}
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
