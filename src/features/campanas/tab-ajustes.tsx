"use client";
import * as React from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  BookOpen,
  Check,
  Copy,
  FileText,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  Panel,
  Spinner,
  Textarea,
} from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura, usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { FormEnsenarContestar } from "./ensenar-contestar";
import { ConfigCorreoIonosPanel } from "./config-correo-ionos";
import {
  contarPalabras,
  cuerpoSinPie,
  emailValido,
  normalizarEmail,
  validarPlantilla,
} from "@/lib/campanas/plantilla";
import {
  trabajadorVivo,
  type BajaCampana,
  type EjemploAprendizaje,
  type EstadoTrabajador,
  type PlantillaCampana,
} from "@/lib/campanas/tipos";
import { useDebounce } from "@/lib/use-vista";
import {
  ETIQUETA_ORIGEN_BAJA,
  PIE_LEGAL_EJEMPLO,
  cargarAprendizaje,
  cargarBajas,
  cargarTrabajador,
  cuentaAtras,
  fechaHoraMadrid,
  registrarBajaManual,
  tiempoRelativo,
} from "./datos";

type Props = {
  plantillas: readonly PlantillaCampana[];
  claveRefresco: number;
  onRefrescarPlantillas: () => Promise<void>;
  onRefrescarContadores: () => Promise<void>;
  onCambioCorreoConfig?: (configurada: boolean) => void;
};

export function TabAjustes({ plantillas, claveRefresco, onRefrescarPlantillas, onRefrescarContadores, onCambioCorreoConfig }: Props) {
  const sb = useSupabase();
  const { empresa, rol } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();
  const puedeToken = rol === "owner" || rol === "admin";

  const [bajas, setBajas] = React.useState<BajaCampana[] | null>(null);
  const [ejemplos, setEjemplos] = React.useState<EjemploAprendizaje[] | null>(null);
  const [trabajador, setTrabajador] = React.useState<EstadoTrabajador | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);

  // Plantilla modal
  const [editandoPlantilla, setEditandoPlantilla] = React.useState<PlantillaCampana | "nueva" | null>(null);
  const [pNombre, setPNombre] = React.useState("");
  const [pAsunto, setPAsunto] = React.useState("");
  const [pCuerpo, setPCuerpo] = React.useState("");
  const [guardandoPlantilla, setGuardandoPlantilla] = React.useState(false);
  const [errorPlantillaModal, setErrorPlantillaModal] = React.useState<string | null>(null);
  const [plantillaBorrar, setPlantillaBorrar] = React.useState<PlantillaCampana | null>(null);
  const [borrandoPlantilla, setBorrandoPlantilla] = React.useState(false);

  // Bajas
  const [buscarBaja, setBuscarBaja] = React.useState("");
  const buscarBajaLenta = useDebounce(buscarBaja, 200);
  const [nuevaBajaEmail, setNuevaBajaEmail] = React.useState("");
  const [nuevaBajaMotivo, setNuevaBajaMotivo] = React.useState("");
  const [guardandoBaja, setGuardandoBaja] = React.useState(false);

  // Aprendizaje
  const [cambiandoEjemploId, setCambiandoEjemploId] = React.useState<string | null>(null);

  // Token del trabajador
  const [confirmarToken, setConfirmarToken] = React.useState(false);
  const [generandoToken, setGenerandoToken] = React.useState(false);
  const [tokenGenerado, setTokenGenerado] = React.useState<string | null>(null);
  const [copiado, setCopiado] = React.useState(false);

  const recargar = React.useCallback(async () => {
    try {
      const [bs, egs, trab] = await Promise.all([
        cargarBajas(sb, empresa.id),
        cargarAprendizaje(sb, empresa.id),
        cargarTrabajador(sb, empresa.id),
      ]);
      setBajas(bs);
      setEjemplos(egs);
      setTrabajador(trab);
      setError(null);
    } catch (e: unknown) {
      setError(errMsg(e));
    }
  }, [sb, empresa.id]);

  React.useEffect(() => {
    void recargar();
  }, [recargar, claveRefresco]);

  const abrirNuevaPlantilla = () => {
    setEditandoPlantilla("nueva");
    setPNombre("");
    setPAsunto("");
    setPCuerpo(`Estimado {{Nombre}}:\n\n\n\n${PIE_LEGAL_EJEMPLO}`);
    setErrorPlantillaModal(null);
  };

  const abrirEditarPlantilla = (p: PlantillaCampana) => {
    setEditandoPlantilla(p);
    setPNombre(p.nombre);
    setPAsunto(p.asunto);
    setPCuerpo(p.cuerpo);
    setErrorPlantillaModal(null);
  };

  const validacionPlantilla = React.useMemo(() => {
    if (!pAsunto.trim()) return "Escribe un asunto.";
    if (pAsunto.trim().length > 200) return "El asunto no puede superar los 200 caracteres.";
    if (!pCuerpo.trim()) return "Escribe el cuerpo de la plantilla.";
    if (pCuerpo.trim().length > 8000) return "El cuerpo no puede superar los 8.000 caracteres.";
    return validarPlantilla({ asunto: pAsunto, cuerpo: pCuerpo });
  }, [pAsunto, pCuerpo]);

  const palabrasPlantilla = React.useMemo(() => contarPalabras(cuerpoSinPie(pCuerpo)), [pCuerpo]);

  const guardarPlantilla = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeEscribir || !editandoPlantilla || !pNombre.trim() || validacionPlantilla !== null) return;
    setGuardandoPlantilla(true);
    setErrorPlantillaModal(null);
    try {
      const carga = {
        nombre: pNombre.trim().slice(0, 120),
        asunto: pAsunto.trim().slice(0, 200),
        cuerpo: pCuerpo.trim().slice(0, 8000),
        updated_at: new Date().toISOString(),
      };
      if (editandoPlantilla === "nueva") {
        const { error: errIns } = await sb.from("campana_plantillas").insert({ ...carga, empresa_id: empresa.id });
        if (errIns) throw new Error(errMsg(errIns));
        setAviso(`Plantilla «${carga.nombre}» creada.`);
      } else {
        const { error: errUpd } = await sb
          .from("campana_plantillas")
          .update(carga)
          .eq("id", editandoPlantilla.id)
          .eq("empresa_id", empresa.id);
        if (errUpd) throw new Error(errMsg(errUpd));
        setAviso(`Plantilla «${carga.nombre}» actualizada.`);
      }
      setEditandoPlantilla(null);
      await onRefrescarPlantillas();
    } catch (e: unknown) {
      setErrorPlantillaModal(errMsg(e));
    } finally {
      setGuardandoPlantilla(false);
    }
  };

  const borrarPlantilla = async () => {
    if (!puedeEscribir || !plantillaBorrar) return;
    setBorrandoPlantilla(true);
    setError(null);
    try {
      const { error: errDel } = await sb
        .from("campana_plantillas")
        .delete()
        .eq("id", plantillaBorrar.id)
        .eq("empresa_id", empresa.id);
      if (errDel) throw new Error(errMsg(errDel));
      setAviso(`Plantilla «${plantillaBorrar.nombre}» borrada.`);
      setPlantillaBorrar(null);
      await onRefrescarPlantillas();
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setBorrandoPlantilla(false);
    }
  };

  const agregarBaja = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeEscribir) return;
    const limpio = normalizarEmail(nuevaBajaEmail);
    if (!emailValido(limpio)) {
      setError("Introduce una dirección de correo válida para dar de baja.");
      return;
    }
    setGuardandoBaja(true);
    setError(null);
    setAviso(null);
    try {
      const res = await registrarBajaManual(sb, empresa.id, limpio, nuevaBajaMotivo);
      setNuevaBajaEmail("");
      setNuevaBajaMotivo("");
      setAviso(
        res.yaEstaba
          ? `${res.email} ya estaba en la lista de bajas.`
          : `${res.email} añadido a la lista permanente de bajas.`,
      );
      await Promise.all([recargar(), onRefrescarContadores()]);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setGuardandoBaja(false);
    }
  };

  const alternarEjemplo = async (ej: EjemploAprendizaje) => {
    if (!puedeEscribir) return;
    setCambiandoEjemploId(ej.id);
    setError(null);
    try {
      const { error: errUpd } = await sb
        .from("campana_aprendizaje")
        .update({ activo: !ej.activo })
        .eq("id", ej.id)
        .eq("empresa_id", empresa.id);
      if (errUpd) throw new Error(errMsg(errUpd));
      await recargar();
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setCambiandoEjemploId(null);
    }
  };

  const generarToken = async () => {
    if (!puedeToken) return;
    setGenerandoToken(true);
    setError(null);
    setCopiado(false);
    try {
      const { data, error: errRpc } = await sb.rpc("camp_generar_token", { p_empresa: empresa.id });
      if (errRpc) throw new Error(errMsg(errRpc));
      const valor = typeof data === "string" ? data : "";
      if (!valor) throw new Error("El servidor no devolvió ningún token.");
      setTokenGenerado(valor);
      setConfirmarToken(false);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setGenerandoToken(false);
    }
  };

  const copiarToken = async () => {
    if (!tokenGenerado) return;
    try {
      await navigator.clipboard.writeText(tokenGenerado);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      setError("No se pudo copiar al portapapeles. Selecciónalo y cópialo manualmente.");
    }
  };

  const bajasFiltradas = React.useMemo(() => {
    const q = buscarBajaLenta.trim().toLowerCase();
    return (bajas ?? []).filter(
      (b) => !q || `${b.email} ${b.motivo} ${b.origen}`.toLowerCase().includes(q),
    );
  }, [bajas, buscarBajaLenta]);

  const vivo = trabajadorVivo(trabajador);
  const faltan = vivo ? cuentaAtras(trabajador?.siguiente_envio_at) : null;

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

      {/* 0. Cuenta de correo IONOS por empresa */}
      <ConfigCorreoIonosPanel onCambioConfig={onCambioCorreoConfig} />

      {/* 1. Plantillas */}
      <Panel>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-orange-300" aria-hidden />
            <h2 className="text-lg font-semibold">Plantillas</h2>
          </div>
          <SoloEscritura>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={abrirNuevaPlantilla}>
              Nueva plantilla
            </Button>
          </SoloEscritura>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Solo texto plano (sin HTML, sin negritas, sin precios ni palabras comerciales). Variables permitidas:{" "}
          <code className="rounded bg-white/10 px-1 py-0.5 text-foreground">{"{{Nombre}}"}</code> y{" "}
          <code className="rounded bg-white/10 px-1 py-0.5 text-foreground">{"{{Empresa}}"}</code>. Pie legal obligatorio con{" "}
          <code className="rounded bg-white/10 px-1 py-0.5 text-foreground">…indicando BAJA…</code>.
        </p>

        {plantillas.length === 0 ? (
          <EmptyState
            title="Aún no hay plantillas"
            text="Crea tu primera plantilla reutilizable con saludo personalizado y pie de baja."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {plantillas.map((p) => (
              <div key={p.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{p.nombre}</div>
                    <div className="truncate text-xs text-orange-200">{p.asunto}</div>
                  </div>
                  <SoloEscritura>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        className="!px-2.5 !py-1.5 !text-xs"
                        aria-label={`Editar plantilla ${p.nombre}`}
                        icon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => abrirEditarPlantilla(p)}
                      />
                      <Button
                        variant="ghost"
                        className="!px-2.5 !py-1.5 !text-xs text-red-300 hover:text-red-200"
                        aria-label={`Borrar plantilla ${p.nombre}`}
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => setPlantillaBorrar(p)}
                      />
                    </div>
                  </SoloEscritura>
                </div>
                <pre className="mt-2 line-clamp-4 whitespace-pre-wrap break-words font-sans text-xs text-muted-foreground">
                  {p.cuerpo}
                </pre>
                <div className="mt-2 text-[11px] text-muted-foreground/80">
                  Actualizada: {fechaHoraMadrid(p.updated_at)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 2. Bajas */}
        <Panel>
          <div className="mb-2 flex items-center gap-2">
            <Ban className="h-4 w-4 text-red-300" aria-hidden />
            <h2 className="text-lg font-semibold">Lista de bajas ({bajas?.length ?? 0})</h2>
          </div>
          <p className="mb-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-muted-foreground">
            Por RGPD y LSSI las bajas no se pueden borrar desde la aplicación: nunca se vuelve a escribir a estas direcciones.
          </p>

          <SoloEscritura>
            <form onSubmit={(e) => void agregarBaja(e)} className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Input
                type="email"
                value={nuevaBajaEmail}
                onChange={(e) => setNuevaBajaEmail(e.target.value)}
                placeholder="correo@dominio.es"
                aria-label="Correo para dar de baja"
                required
              />
              <Input
                value={nuevaBajaMotivo}
                onChange={(e) => setNuevaBajaMotivo(e.target.value)}
                placeholder="Motivo (opcional)"
                aria-label="Motivo de la baja"
                maxLength={300}
              />
              <Button variant="danger" type="submit" loading={guardandoBaja} icon={<Ban className="h-4 w-4" />}>
                Añadir baja
              </Button>
            </form>
          </SoloEscritura>

          <div className="relative mb-3">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="!pl-9"
              type="search"
              value={buscarBaja}
              onChange={(e) => setBuscarBaja(e.target.value)}
              placeholder="Buscar correo o motivo"
              aria-label="Buscar en la lista de bajas"
            />
          </div>

          {bajas === null ? (
            <div className="grid place-items-center py-8"><Spinner /></div>
          ) : bajasFiltradas.length === 0 ? (
            <EmptyState
              title={bajas.length === 0 ? "Sin bajas registradas" : "Sin coincidencias"}
              text={bajas.length === 0 ? "Cuando un contacto pida BAJA aparecerá aquí automáticamente." : "Prueba con otro término."}
            />
          ) : (
            <div className="max-h-80 overflow-y-auto">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Correo</th>
                    <th className="hidden sm:table-cell">Origen</th>
                    <th className="hidden sm:table-cell">Fecha</th>
                  </tr>
                </thead>
                <tbody>
                  {bajasFiltradas.map((b) => (
                    <tr key={b.email}>
                      <td>
                        <div className="font-medium">{b.email}</div>
                        {b.motivo && <div className="text-xs text-muted-foreground">{b.motivo}</div>}
                      </td>
                      <td className="hidden text-xs text-muted-foreground sm:table-cell">
                        {ETIQUETA_ORIGEN_BAJA[b.origen]}
                      </td>
                      <td className="num hidden text-xs text-muted-foreground sm:table-cell">
                        {fechaHoraMadrid(b.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        {/* 3. Trabajador y token */}
        <Panel className="h-fit space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-orange-300" aria-hidden />
              <h2 className="text-lg font-semibold">Trabajador (Hetzner)</h2>
            </div>
            <div className="flex gap-1.5">
              <Badge tone={vivo ? "ok" : "bad"}>{vivo ? "● Vivo" : "Caído"}</Badge>
              {trabajador && (
                <Badge tone={trabajador.live ? "warn" : "info"}>
                  {trabajador.live ? "Real" : "Simulación"}
                </Badge>
              )}
            </div>
          </div>

          {trabajador ? (
            <dl className="grid grid-cols-1 gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Último latido</dt>
                <dd className="num font-medium">{tiempoRelativo(trabajador.latido_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Estado</dt>
                <dd className="font-medium">{trabajador.estado || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Buzón IMAP leído</dt>
                <dd className="num font-medium">{tiempoRelativo(trabajador.buzon_leido_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Versión</dt>
                <dd className="num font-medium">{trabajador.version || "—"}</dd>
              </div>
              {faltan && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Siguiente envío</dt>
                  <dd className="num font-medium text-orange-200">{faltan}</dd>
                </div>
              )}
              {trabajador.mensaje && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Mensaje</dt>
                  <dd className="text-xs text-foreground/90">{trabajador.mensaje}</dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              Todavía no se ha registrado ningún latido del trabajador para esta empresa.
            </p>
          )}

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <KeyRound className="h-4 w-4 text-orange-300" aria-hidden />
              <span>Token de autenticación</span>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              El trabajador no usa <code>service_role</code>: solo entra por funciones <code>camp_*</code> con este token propio (en la base de datos se guarda únicamente su huella SHA-256). Al generar uno nuevo, el anterior deja de valer al instante.
            </p>

            {puedeToken ? (
              <div className="space-y-3">
                <Button
                  icon={<KeyRound className="h-4 w-4" />}
                  onClick={() => setConfirmarToken(true)}
                  disabled={generandoToken}
                >
                  Generar token
                </Button>

                {tokenGenerado && (
                  <div className="space-y-2 rounded-2xl border border-orange-400/40 bg-orange-500/10 p-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-orange-200">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                      <span>Cópialo ahora: solo se muestra esta vez. El token anterior ya no sirve.</span>
                    </div>
                    <div className="overflow-x-auto rounded-xl bg-black/40 p-2.5 font-mono text-xs text-foreground break-all">
                      {tokenGenerado}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        className="!px-3 !py-1.5 !text-xs"
                        icon={copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        onClick={() => void copiarToken()}
                      >
                        {copiado ? "Copiado" : "Copiar token"}
                      </Button>
                      <Button
                        variant="ghost"
                        className="!px-3 !py-1.5 !text-xs"
                        onClick={() => setTokenGenerado(null)}
                      >
                        Ya lo guardé, ocultar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Solo el propietario o un administrador de la empresa puede generar o rotar el token del trabajador.
              </p>
            )}
          </div>
        </Panel>
      </div>

      {/* 4. Aprendizaje IA */}
      <Panel>
        <div className="mb-2 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-orange-300" aria-hidden />
          <h2 className="text-lg font-semibold">Aprendizaje de estilo ({ejemplos?.length ?? 0})</h2>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Ejemplos de respuestas reales que Gemini toma como referencia de tono. Activa o desactiva los que quieras incluir.
        </p>
        <FormEnsenarContestar onGuardado={recargar} />

        {ejemplos === null ? (
          <div className="grid place-items-center py-8"><Spinner /></div>
        ) : ejemplos.length === 0 ? (
          <EmptyState
            title="Sin ejemplos todavía"
            text="El trabajador irá guardando ejemplos a partir de tus respuestas aprobadas o del buzón."
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {ejemplos.map((ej) => (
              <li key={ej.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Badge tone={ej.activo ? "ok" : "neutral"}>{ej.activo ? "Activo" : "Inactivo"}</Badge>
                  <SoloEscritura>
                    <Button
                      variant="ghost"
                      className="!px-3 !py-1.5 !text-xs"
                      loading={cambiandoEjemploId === ej.id}
                      disabled={cambiandoEjemploId !== null}
                      onClick={() => void alternarEjemplo(ej)}
                    >
                      {ej.activo ? "Desactivar" : "Activar"}
                    </Button>
                  </SoloEscritura>
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cliente</div>
                <p className="mb-2 mt-0.5 whitespace-pre-wrap break-words text-xs text-foreground/90">{ej.cliente}</p>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Tu respuesta</div>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted-foreground">{ej.respuesta}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* Modal crear / editar plantilla */}
      <Modal
        open={editandoPlantilla !== null}
        onClose={() => { if (!guardandoPlantilla) setEditandoPlantilla(null); }}
        title={editandoPlantilla === "nueva" ? "Nueva plantilla" : "Editar plantilla"}
        size="lg"
        footer={
          <>
            <Button variant="ghost" disabled={guardandoPlantilla} onClick={() => setEditandoPlantilla(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              loading={guardandoPlantilla}
              disabled={!pNombre.trim() || validacionPlantilla !== null}
              onClick={(e) => void guardarPlantilla(e)}
            >
              Guardar plantilla
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void guardarPlantilla(e)} className="space-y-3">
          {errorPlantillaModal && (
            <div role="alert"><ErrorBox message={errorPlantillaModal} /></div>
          )}
          <Field label="Nombre interno">
            <Input
              value={pNombre}
              onChange={(e) => setPNombre(e.target.value)}
              maxLength={120}
              placeholder="Ej. Presentación OCT"
              required
            />
          </Field>
          <Field label="Asunto">
            <Input
              value={pAsunto}
              onChange={(e) => setPAsunto(e.target.value)}
              maxLength={200}
              placeholder="Ej. Colaboración en obra nueva · {{Empresa}}"
              required
            />
          </Field>
          <Field
            label="Cuerpo (texto plano)"
            hint={`Variables: {{Nombre}} y {{Empresa}}. «Estimado {{Nombre}}» adapta el género automáticamente. ${palabrasPlantilla} palabras sin pie legal.`}
          >
            <Textarea
              rows={8}
              value={pCuerpo}
              onChange={(e) => setPCuerpo(e.target.value)}
              maxLength={8000}
              required
            />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs text-muted-foreground">
            <span>Pie obligatorio: debe incluir «…indicando BAJA…».</span>
            <Button
              variant="ghost"
              className="!px-2.5 !py-1 !text-xs"
              onClick={() => setPCuerpo((prev) => `${prev.trimEnd()}\n\n${PIE_LEGAL_EJEMPLO}`)}
            >
              Insertar pie legal
            </Button>
          </div>
          {validacionPlantilla && (
            <div role="alert" className="rounded-2xl border border-red-400/35 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {validacionPlantilla}
            </div>
          )}
        </form>
      </Modal>

      {/* Modal confirmar borrado plantilla */}
      <Modal
        open={plantillaBorrar !== null}
        onClose={() => { if (!borrandoPlantilla) setPlantillaBorrar(null); }}
        title="Borrar plantilla"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={borrandoPlantilla} onClick={() => setPlantillaBorrar(null)}>Cancelar</Button>
            <Button variant="danger" loading={borrandoPlantilla} onClick={() => void borrarPlantilla()}>Sí, borrar</Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          ¿Seguro que quieres borrar la plantilla <strong className="text-foreground">«{plantillaBorrar?.nombre}»</strong>? Las campañas ya creadas conservan su propio asunto y cuerpo.
        </p>
      </Modal>

      {/* Modal confirmar generación de token */}
      <Modal
        open={confirmarToken}
        onClose={() => { if (!generandoToken) setConfirmarToken(false); }}
        title="Generar nuevo token del trabajador"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={generandoToken} onClick={() => setConfirmarToken(false)}>Cancelar</Button>
            <Button
              variant="danger"
              icon={<KeyRound className="h-4 w-4" />}
              loading={generandoToken}
              onClick={() => void generarToken()}
            >
              Generar y reemplazar
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Si ya había un trabajador configurado, <strong>el token anterior dejará de valer inmediatamente</strong>. El nuevo token solo se mostrará una vez.
        </p>
      </Modal>
    </div>
  );
}
