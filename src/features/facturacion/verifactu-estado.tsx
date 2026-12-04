"use client";
import * as React from "react";
import { Ban, ChevronDown, ChevronUp, RefreshCw, ShieldCheck, Wrench } from "lucide-react";
import { Badge, Button, Card, ErrorBox, Field, Modal, Textarea } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { ETIQUETA, TONO, estadoVerifactu, type RegistroResumen } from "@/lib/verifactu/estado";

type VfRegistro = RegistroResumen & {
  huella: string;
  fecha_hora_huso: string;
  created_at: string;
  motivo: string | null;
};

type VfEvento = {
  id: number;
  registro_id: string;
  estado: string;
  detalle: string | null;
  at: string;
};

const ETIQUETA_EVENTO: Record<string, string> = {
  sin_envio: "Registrado (sin envío)",
  pendiente: "Pendiente de envío",
  enviando: "Enviando a la AEAT",
  aceptado: "Aceptado por la AEAT",
  aceptado_con_errores: "Aceptado con errores",
  rechazado: "Rechazado por la AEAT",
};

function fechaHoraES(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function horaLocalES(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hoy = new Date();
  const mismoDia =
    d.getFullYear() === hoy.getFullYear() &&
    d.getMonth() === hoy.getMonth() &&
    d.getDate() === hoy.getDate();
  return mismoDia
    ? d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : fechaHoraES(iso);
}

export function PanelVerifactu({
  documentoId,
  empresaId,
  emitida,
  esFactura,
  onCambio,
}: {
  documentoId: string;
  empresaId: string;
  emitida: boolean;
  esFactura: boolean;
  onCambio?: () => void;
}) {
  const sb = useSupabase();

  const [registros, setRegistros] = React.useState<VfRegistro[]>([]);
  const [eventos, setEventos] = React.useState<VfEvento[]>([]);
  const [cargando, setCargando] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [accion, setAccion] = React.useState<"reintentar" | "subsanar" | "anular" | null>(null);
  const [historialAbierto, setHistorialAbierto] = React.useState(false);
  const [modalAnular, setModalAnular] = React.useState(false);
  const [motivo, setMotivo] = React.useState("");

  const activo = esFactura && emitida;

  const cargar = React.useCallback(async () => {
    if (!activo) return;
    const { data, error: eReg } = await sb
      .from("vf_registros")
      .select(
        "id,tipo,seq,modo,entorno,estado,codigo_error,descripcion_error,proximo_intento,intentos,csv,huella,fecha_hora_huso,created_at,motivo",
      )
      .eq("documento_id", documentoId)
      .order("seq");

    if (eReg) {
      setError(eReg.message);
      setCargando(false);
      return;
    }

    const lista = (data ?? []) as VfRegistro[];
    setRegistros(lista);

    if (lista.length > 0) {
      const ids = lista.map((r) => r.id);
      const { data: evs, error: eEv } = await sb
        .from("vf_registro_eventos")
        .select("id,registro_id,estado,detalle,at")
        .in("registro_id", ids)
        .order("at");
      if (eEv) {
        setError(eEv.message);
      } else {
        setEventos((evs ?? []) as VfEvento[]);
      }
    } else {
      setEventos([]);
    }
    setCargando(false);
  }, [activo, sb, documentoId]);

  React.useEffect(() => {
    if (!activo) return;
    setCargando(true);
    void cargar();
  }, [activo, cargar]);

  const resumen = React.useMemo(() => estadoVerifactu(registros, emitida), [registros, emitida]);
  const { estado, ultimo, requiereAccion } = resumen;
  const ultimoReg = React.useMemo(
    () => (ultimo ? registros.find((r) => r.id === ultimo.id) ?? null : null),
    [registros, ultimo],
  );

  const enTransito =
    activo &&
    (estado === "PENDIENTE_ENVIO" || estado === "ENVIANDO" || estado === "ANULACION_PENDIENTE");

  React.useEffect(() => {
    if (!enTransito) return;
    const timer = window.setInterval(() => {
      void cargar();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [enTransito, cargar]);

  const eventosPorRegistro = React.useMemo(() => {
    const mapa = new Map<string, VfEvento[]>();
    for (const ev of eventos) {
      const arr = mapa.get(ev.registro_id);
      if (arr) arr.push(ev);
      else mapa.set(ev.registro_id, [ev]);
    }
    return mapa;
  }, [eventos]);

  if (!activo) return null;

  async function dispararEnvio() {
    try {
      const res = await fetch("/api/verifactu/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresa_id: empresaId }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        if (j?.error) setError(j.error);
      }
    } catch {
      // Si falla la llamada inmediata, la cola programada reintentará el envío.
    }
  }

  async function reintentarAhora() {
    setAccion("reintentar");
    setError(null);
    const { error: e } = await sb.rpc("vf_reintentar_ya", { p_empresa: empresaId });
    if (e) {
      setError(e.message);
      setAccion(null);
      return;
    }
    await dispararEnvio();
    await cargar();
    setAccion(null);
  }

  async function subsanar() {
    if (!ultimo) return;
    setAccion("subsanar");
    setError(null);
    const { error: e } = await sb.rpc("vf_subsanar", { p_registro: ultimo.id });
    if (e) {
      setError(e.message);
      setAccion(null);
      return;
    }
    await dispararEnvio();
    await cargar();
    setAccion(null);
  }

  async function confirmarAnulacion() {
    const limpio = motivo.trim();
    if (!limpio) return;
    setAccion("anular");
    setError(null);
    const { error: e } = await sb.rpc("anular_factura", { p_doc: documentoId, p_motivo: limpio });
    if (e) {
      setError(e.message);
      setAccion(null);
      return;
    }
    await dispararEnvio();
    setModalAnular(false);
    setMotivo("");
    await cargar();
    setAccion(null);
    onCambio?.();
  }

  const mostrarReintentar = estado === "PENDIENTE_ENVIO" || estado === "ANULACION_PENDIENTE";
  const mostrarSubsanar =
    estado === "RECHAZADA" || estado === "ANULACION_RECHAZADA" || estado === "ACEPTADA_CON_ERRORES";
  const mostrarAnular = estado !== "ANULADA" && estado !== "ANULACION_PENDIENTE";

  const detalleErrorAeat = requiereAccion
    ? [ultimo?.codigo_error ? `Código ${ultimo.codigo_error}` : null, ultimo?.descripcion_error]
        .filter(Boolean)
        .join(" · ") || "La AEAT ha devuelto incidencias en este registro."
    : null;

  return (
    <Card className="grid gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4 text-orange-300" />
          VERI*FACTU
        </h3>
        <Badge tone={TONO[estado]}>{cargando ? "Cargando…" : ETIQUETA[estado]}</Badge>
      </div>

      {ultimoReg?.modo === "no_verifactu" && (
        <p className="text-xs text-muted-foreground">
          Sistema NO VERI*FACTU: el registro se conserva en la app y no se remite a la AEAT.
        </p>
      )}

      {ultimoReg?.entorno === "pruebas" && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Entorno de PRUEBAS de la AEAT: no tiene validez fiscal.
        </div>
      )}

      {(estado === "PENDIENTE_ENVIO" || estado === "ANULACION_PENDIENTE") && ultimoReg && (
        <div className="grid gap-1 text-xs text-muted-foreground">
          <div>
            Intentos: <strong className="num text-foreground">{ultimoReg.intentos ?? 0}</strong> · Próximo intento:{" "}
            <strong className="num text-foreground">{horaLocalES(ultimoReg.proximo_intento)}</strong>
          </div>
          {ultimoReg.descripcion_error && (
            <div className="text-amber-200/90">{ultimoReg.descripcion_error}</div>
          )}
        </div>
      )}

      {ultimoReg?.csv && (
        <div className="text-xs text-muted-foreground">
          CSV: <span className="num font-mono text-foreground">{ultimoReg.csv}</span>
        </div>
      )}

      <ErrorBox message={detalleErrorAeat} />
      <ErrorBox message={error} />

      <div className="flex flex-wrap gap-2">
        {mostrarReintentar && (
          <Button
            variant="glass"
            className="!px-3 !py-1.5 text-xs"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={accion === "reintentar"}
            disabled={accion !== null}
            onClick={reintentarAhora}
          >
            Reintentar ahora
          </Button>
        )}
        {mostrarSubsanar && (
          <Button
            variant="glass"
            className="!px-3 !py-1.5 text-xs"
            icon={<Wrench className="h-3.5 w-3.5" />}
            loading={accion === "subsanar"}
            disabled={accion !== null}
            onClick={subsanar}
          >
            Subsanar
          </Button>
        )}
        {mostrarAnular && (
          <Button
            variant="glass"
            className="!px-3 !py-1.5 text-xs"
            icon={<Ban className="h-3.5 w-3.5" />}
            disabled={accion !== null}
            onClick={() => {
              setError(null);
              setMotivo("");
              setModalAnular(true);
            }}
          >
            Anular factura
          </Button>
        )}
        {registros.length > 0 && (
          <Button
            variant="glass"
            className="!px-3 !py-1.5 text-xs"
            icon={historialAbierto ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            onClick={() => setHistorialAbierto((v) => !v)}
          >
            Historial
          </Button>
        )}
      </div>

      {historialAbierto && registros.length > 0 && (
        <div className="grid gap-3 border-t border-white/10 pt-3 text-xs">
          {registros.map((r) => {
            const listaEv = eventosPorRegistro.get(r.id) ?? [];
            return (
              <div key={r.id} className="grid gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    #{r.seq} · {r.tipo === "anulacion" ? "Anulación" : "Alta"}
                  </span>
                  <span className="num text-muted-foreground">{fechaHoraES(r.fecha_hora_huso)}</span>
                </div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  Huella: <span className="text-foreground">{r.huella.slice(0, 12)}…</span>
                </div>
                {r.motivo && <div className="text-muted-foreground">Motivo: {r.motivo}</div>}
                {listaEv.length > 0 && (
                  <ul className="mt-1 grid gap-1 border-t border-white/10 pt-1.5">
                    {listaEv.map((ev) => (
                      <li key={ev.id} className="flex flex-wrap items-baseline justify-between gap-2 text-[11px]">
                        <span>
                          <span className="font-medium text-foreground">
                            {ETIQUETA_EVENTO[ev.estado] ?? ev.estado}
                          </span>
                          {ev.detalle ? <span className="text-muted-foreground"> · {ev.detalle}</span> : null}
                        </span>
                        <span className="num text-muted-foreground">{fechaHoraES(ev.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalAnular}
        onClose={() => accion !== "anular" && setModalAnular(false)}
        title="Anular factura"
        footer={
          <>
            <Button variant="ghost" disabled={accion === "anular"} onClick={() => setModalAnular(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={accion === "anular"}
              disabled={!motivo.trim()}
              onClick={confirmarAnulacion}
            >
              Anular
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">
          La anulación es para facturas expedidas por error (no hubo operación real). Si hay que corregir importes o
          datos, emite una factura rectificativa. La factura no se borra: se genera un registro de anulación encadenado.
        </p>
        <Field label="Motivo de la anulación *">
          <Textarea
            rows={3}
            required
            placeholder="Indica el motivo por el que se anula esta factura"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            autoFocus
          />
        </Field>
        {error && (
          <div className="mt-3">
            <ErrorBox message={error} />
          </div>
        )}
      </Modal>
    </Card>
  );
}
