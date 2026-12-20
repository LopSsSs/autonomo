"use client";
import * as React from "react";
import { Ban, ChevronLeft, ChevronRight, CopyMinus, Eye, Search, Sparkles, Trash2, Upload, Users } from "lucide-react";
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
  Panel,
  Select,
  Spinner,
} from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura, usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { detectarDuplicadosContactos } from "@/lib/campanas/duplicados";
import { normalizarEmail, renderizar } from "@/lib/campanas/plantilla";
import type { ContactoCampana, PlantillaCampana } from "@/lib/campanas/tipos";
import { useDebounce } from "@/lib/use-vista";
import {
  TAMANO_PAGINA_CONTACTOS,
  cargarBajas,
  cargarContactos,
  dividirEnLotes,
  registrarBajaManual,
} from "./datos";

type Filtro = "todos" | "limpieza" | "bajas";

type Props = {
  plantillas: readonly PlantillaCampana[];
  claveRefresco: number;
  onAbrirImportar: () => void;
  onRefrescarContadores: () => Promise<void>;
};

export function TabContactos({ plantillas, claveRefresco, onAbrirImportar, onRefrescarContadores }: Props) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();

  const [contactos, setContactos] = React.useState<ContactoCampana[] | null>(null);
  const [bajasSet, setBajasSet] = React.useState<Set<string>>(() => new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);

  const [busqueda, setBusqueda] = React.useState("");
  const busquedaLenta = useDebounce(busqueda, 200);
  const [filtro, setFiltro] = React.useState<Filtro>("todos");
  const [pagina, setPagina] = React.useState(1);

  const [seleccionadoId, setSeleccionadoId] = React.useState<string | null>(null);
  const [plantillaPreviewId, setPlantillaPreviewId] = React.useState<string>("");

  const [limpiandoIa, setLimpiandoIa] = React.useState(false);
  const [abrirLimpiarDup, setAbrirLimpiarDup] = React.useState(false);
  const [incluirMismaEmpresa, setIncluirMismaEmpresa] = React.useState(false);
  const [borrandoDup, setBorrandoDup] = React.useState(false);
  const [contactoBorrar, setContactoBorrar] = React.useState<ContactoCampana | null>(null);
  const [borrando, setBorrando] = React.useState(false);

  const [contactoBaja, setContactoBaja] = React.useState<ContactoCampana | null>(null);
  const [motivoBaja, setMotivoBaja] = React.useState("");
  const [guardandoBaja, setGuardandoBaja] = React.useState(false);

  React.useEffect(() => {
    if (!plantillaPreviewId && plantillas[0]) {
      setPlantillaPreviewId(plantillas[0].id);
    }
  }, [plantillas, plantillaPreviewId]);

  const recargar = React.useCallback(async () => {
    try {
      const [cs, bs] = await Promise.all([
        cargarContactos(sb, empresa.id),
        cargarBajas(sb, empresa.id),
      ]);
      setContactos(cs);
      setBajasSet(new Set(bs.map((b) => normalizarEmail(b.email))));
      setError(null);
    } catch (e: unknown) {
      setError(errMsg(e));
    }
  }, [sb, empresa.id]);

  React.useEffect(() => {
    void recargar();
  }, [recargar, claveRefresco]);

  React.useEffect(() => {
    setPagina(1);
  }, [busquedaLenta, filtro]);

  const cuentas = React.useMemo(() => {
    const lista = contactos ?? [];
    let sinLimpiar = 0;
    let limpiezaPendiente = 0;
    let enBajas = 0;
    for (const c of lista) {
      if (c.limpieza === "no") sinLimpiar++;
      if (c.limpieza === "pendiente") limpiezaPendiente++;
      if (bajasSet.has(normalizarEmail(c.email))) enBajas++;
    }
    return { total: lista.length, sinLimpiar, limpiezaPendiente, enBajas };
  }, [contactos, bajasSet]);

  const filtrados = React.useMemo(() => {
    const q = busquedaLenta.trim().toLowerCase();
    return (contactos ?? []).filter((c) => {
      const esBaja = bajasSet.has(normalizarEmail(c.email));
      if (filtro === "limpieza" && c.limpieza !== "pendiente") return false;
      if (filtro === "bajas" && !esBaja) return false;
      if (!q) return true;
      return `${c.nombre} ${c.empresa_nombre} ${c.email} ${c.telefono} ${c.telefono2}`.toLowerCase().includes(q);
    });
  }, [contactos, bajasSet, filtro, busquedaLenta]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / TAMANO_PAGINA_CONTACTOS));
  const paginaSegura = Math.min(pagina, totalPaginas);
  const desdeIdx = (paginaSegura - 1) * TAMANO_PAGINA_CONTACTOS;
  const visibles = React.useMemo(
    () => filtrados.slice(desdeIdx, desdeIdx + TAMANO_PAGINA_CONTACTOS),
    [filtrados, desdeIdx],
  );

  const contactoPreview = React.useMemo(
    () => visibles.find((c) => c.id === seleccionadoId) ?? visibles[0] ?? null,
    [visibles, seleccionadoId],
  );

  const plantillaPreview = React.useMemo(
    () => plantillas.find((p) => p.id === plantillaPreviewId) ?? plantillas[0] ?? null,
    [plantillas, plantillaPreviewId],
  );

  const previewRender = React.useMemo(() => {
    if (!contactoPreview || !plantillaPreview) return null;
    try {
      const res = renderizar(
        { asunto: plantillaPreview.asunto, cuerpo: plantillaPreview.cuerpo },
        { nombre: contactoPreview.nombre, empresa: contactoPreview.empresa_nombre },
      );
      return { ok: true as const, ...res };
    } catch (e: unknown) {
      return { ok: false as const, error: errMsg(e) };
    }
  }, [contactoPreview, plantillaPreview]);

  const duplicadosBase = React.useMemo(
    () => detectarDuplicadosContactos(contactos ?? [], { incluirMismaEmpresa: false }),
    [contactos],
  );

  const duplicadosModal = React.useMemo(
    () => detectarDuplicadosContactos(contactos ?? [], { incluirMismaEmpresa }),
    [contactos, incluirMismaEmpresa],
  );

  const confirmarBorradoDuplicados = async () => {
    if (!puedeEscribir || duplicadosModal.idsEliminar.length === 0) return;
    setBorrandoDup(true);
    setError(null);
    setAviso(null);
    try {
      const ids = duplicadosModal.idsEliminar;
      for (const lote of dividirEnLotes(ids, 200)) {
        const { error: errDel } = await sb
          .from("campana_contactos")
          .delete()
          .eq("empresa_id", empresa.id)
          .in("id", lote);
        if (errDel) throw new Error(errMsg(errDel));
      }
      setAviso(
        `Eliminados ${ids.length} ${ids.length === 1 ? "contacto duplicado" : "contactos duplicados"}.`,
      );
      setAbrirLimpiarDup(false);
      await Promise.all([recargar(), onRefrescarContadores()]);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setBorrandoDup(false);
    }
  };

  const pedirLimpiezaIa = async () => {
    if (!puedeEscribir || cuentas.sinLimpiar === 0) return;
    setLimpiandoIa(true);
    setError(null);
    setAviso(null);
    try {
      const { error: errUpd } = await sb
        .from("campana_contactos")
        .update({ limpieza: "pendiente" })
        .eq("empresa_id", empresa.id)
        .eq("limpieza", "no");
      if (errUpd) throw new Error(errMsg(errUpd));
      setAviso(`Marcados ${cuentas.sinLimpiar} contactos para limpieza con IA. El trabajador los normalizará en segundo plano.`);
      await recargar();
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setLimpiandoIa(false);
    }
  };

  const confirmarBorrado = async () => {
    if (!contactoBorrar || !puedeEscribir) return;
    setBorrando(true);
    setError(null);
    try {
      const { error: errDel } = await sb
        .from("campana_contactos")
        .delete()
        .eq("id", contactoBorrar.id)
        .eq("empresa_id", empresa.id);
      if (errDel) throw new Error(errMsg(errDel));
      setAviso(`Contacto ${contactoBorrar.email} eliminado.`);
      setContactoBorrar(null);
      await Promise.all([recargar(), onRefrescarContadores()]);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setBorrando(false);
    }
  };

  const confirmarBaja = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!contactoBaja || !puedeEscribir) return;
    setGuardandoBaja(true);
    setError(null);
    try {
      const res = await registrarBajaManual(sb, empresa.id, contactoBaja.email, motivoBaja);
      setAviso(
        res.yaEstaba
          ? `${res.email} ya estaba en la lista de bajas.`
          : `${res.email} añadido a la lista de bajas. No se le volverá a escribir.`,
      );
      setContactoBaja(null);
      setMotivoBaja("");
      await Promise.all([recargar(), onRefrescarContadores()]);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setGuardandoBaja(false);
    }
  };

  if (contactos === null && !error) {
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
      {aviso && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
          <span>{aviso}</span>
          <Button variant="ghost" className="!px-2 !py-1 !text-xs" onClick={() => setAviso(null)}>Ocultar</Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Contactos importados</h2>
            <SoloEscritura>
              <div className="flex flex-wrap gap-2">
                <Button
                  icon={<Sparkles className="h-4 w-4" />}
                  loading={limpiandoIa}
                  disabled={cuentas.sinLimpiar === 0}
                  onClick={() => void pedirLimpiezaIa()}
                >
                  Limpiar con IA{cuentas.sinLimpiar > 0 ? ` (${cuentas.sinLimpiar})` : ""}
                </Button>
                <Button
                  icon={<CopyMinus className="h-4 w-4" />}
                  disabled={cuentas.total < 2}
                  onClick={() => {
                    setIncluirMismaEmpresa(false);
                    setAbrirLimpiarDup(true);
                  }}
                >
                  Limpiar contactos{duplicadosBase.idsEliminar.length > 0 ? ` (${duplicadosBase.idsEliminar.length})` : ""}
                </Button>
                <Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={onAbrirImportar}>
                  Importar Excel o CSV
                </Button>
              </div>
            </SoloEscritura>
          </div>

          <div className="relative mb-3">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="!pl-9"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, empresa, correo o teléfono"
              aria-label="Buscar contactos de campañas"
            />
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            <Chip active={filtro === "todos"} onClick={() => setFiltro("todos")}>
              Todos · {cuentas.total}
            </Chip>
            <Chip active={filtro === "limpieza"} onClick={() => setFiltro("limpieza")}>
              Limpieza pendiente · {cuentas.limpiezaPendiente}
            </Chip>
            <Chip active={filtro === "bajas"} onClick={() => setFiltro("bajas")}>
              Bajas · {cuentas.enBajas}
            </Chip>
          </div>

          {visibles.length === 0 ? (
            <EmptyState
              icon={<Users className="h-8 w-8" />}
              title={cuentas.total === 0 ? "Aún no tienes contactos importados" : "Sin resultados"}
              text={
                cuentas.total === 0
                  ? "Sube un archivo .xlsx o .csv y detectaremos las columnas automáticamente."
                  : "Prueba con otro texto o cambia el filtro."
              }
              action={
                cuentas.total === 0 ? (
                  <SoloEscritura>
                    <Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={onAbrirImportar}>
                      Importar Excel o CSV
                    </Button>
                  </SoloEscritura>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="glass-table">
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Empresa</th>
                      <th className="hidden sm:table-cell">Correo</th>
                      <th className="hidden sm:table-cell">Teléfono</th>
                      <th className="text-right"><span className="sr-only">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((c) => {
                      const esBaja = bajasSet.has(normalizarEmail(c.email));
                      const activo = contactoPreview?.id === c.id;
                      const tels = [c.telefono, c.telefono2].filter(Boolean).join(" · ");
                      return (
                        <tr
                          key={c.id}
                          onClick={() => setSeleccionadoId(c.id)}
                          className={activo ? "cursor-pointer bg-white/[0.06]" : "cursor-pointer"}
                        >
                          <td>
                            <div className="font-medium">{c.nombre || "—"}</div>
                            <div className="text-xs text-muted-foreground sm:hidden">{c.email}</div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {esBaja && <Badge tone="bad">Baja</Badge>}
                              {c.limpieza === "hecha" && <Badge tone="info">Corregido por IA</Badge>}
                              {c.limpieza === "pendiente" && <Badge tone="warn">Limpieza pendiente</Badge>}
                            </div>
                          </td>
                          <td>{c.empresa_nombre || "—"}</td>
                          <td className="hidden text-muted-foreground sm:table-cell">{c.email}</td>
                          <td className="num hidden text-muted-foreground sm:table-cell">{tels || "—"}</td>
                          <td className="text-right" onClick={(ev) => ev.stopPropagation()}>
                            {puedeEscribir && (
                              <div className="inline-flex flex-wrap justify-end gap-1">
                                {!esBaja && (
                                  <Button
                                    variant="ghost"
                                    className="!px-2.5 !py-1.5 !text-xs"
                                    title="Dar de baja"
                                    aria-label={`Dar de baja a ${c.email}`}
                                    icon={<Ban className="h-3.5 w-3.5" />}
                                    onClick={() => {
                                      setContactoBaja(c);
                                      setMotivoBaja("");
                                    }}
                                  >
                                    <span className="hidden xl:inline">Baja</span>
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  className="!px-2.5 !py-1.5 !text-xs text-red-300 hover:text-red-200"
                                  title="Borrar contacto"
                                  aria-label={`Borrar ${c.email}`}
                                  icon={<Trash2 className="h-3.5 w-3.5" />}
                                  onClick={() => setContactoBorrar(c)}
                                />
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-muted-foreground">
                <span className="num">
                  Mostrando {desdeIdx + 1}–{Math.min(desdeIdx + visibles.length, filtrados.length)} de {filtrados.length}
                </span>
                {totalPaginas > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      className="!px-2.5 !py-1.5 !text-xs"
                      disabled={paginaSegura <= 1}
                      icon={<ChevronLeft className="h-3.5 w-3.5" />}
                      onClick={() => setPagina((p) => Math.max(1, p - 1))}
                    >
                      Anterior
                    </Button>
                    <span className="num">
                      Página {paginaSegura} de {totalPaginas}
                    </span>
                    <Button
                      variant="ghost"
                      className="!px-2.5 !py-1.5 !text-xs"
                      disabled={paginaSegura >= totalPaginas}
                      onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                    >
                      Siguiente
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </Panel>

        <Card className="h-fit">
          <div className="mb-3 flex items-center gap-2">
            <Eye className="h-4 w-4 text-orange-300" aria-hidden />
            <h3 className="font-semibold">Vista previa del correo</h3>
          </div>
          {plantillas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Crea una plantilla en la pestaña <strong>Ajustes</strong> para previsualizar cómo queda el saludo para cada contacto.
            </p>
          ) : !contactoPreview ? (
            <p className="text-sm text-muted-foreground">Selecciona un contacto de la tabla para ver el correo renderizado.</p>
          ) : (
            <div className="space-y-3">
              {plantillas.length > 1 && (
                <Field label="Plantilla">
                  <Select value={plantillaPreview?.id ?? ""} onChange={(e) => setPlantillaPreviewId(e.target.value)}>
                    {plantillas.map((p) => (
                      <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                  </Select>
                </Field>
              )}
              <div className="rounded-2xl bg-black/25 p-4 text-sm leading-relaxed">
                <div className="mb-1 truncate text-xs text-muted-foreground">Para: {contactoPreview.email}</div>
                {contactoPreview.origen && (
                  <div className="mb-2 truncate text-[11px] text-muted-foreground/80">Origen: {contactoPreview.origen}</div>
                )}
                {previewRender?.ok ? (
                  <>
                    <div className="mb-2 border-b border-white/10 pb-2 text-xs font-semibold text-orange-200">
                      {previewRender.asunto}
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-muted-foreground">
                      {previewRender.cuerpo}
                    </pre>
                  </>
                ) : previewRender ? (
                  <p role="alert" className="text-xs text-red-300">{previewRender.error}</p>
                ) : null}
              </div>
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={abrirLimpiarDup}
        onClose={() => { if (!borrandoDup) setAbrirLimpiarDup(false); }}
        title="Limpiar contactos duplicados"
        size="lg"
        footer={
          <>
            <Button variant="ghost" disabled={borrandoDup} onClick={() => setAbrirLimpiarDup(false)}>
              Cerrar
            </Button>
            {duplicadosModal.idsEliminar.length > 0 && (
              <Button
                variant="danger"
                icon={<Trash2 className="h-4 w-4" />}
                loading={borrandoDup}
                onClick={() => void confirmarBorradoDuplicados()}
              >
                Borrar {duplicadosModal.idsEliminar.length} duplicados
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Detectamos contactos repetidos por <strong>mismo correo</strong>, <strong>mismo teléfono</strong> o <strong>mismo nombre y empresa</strong>. En cada grupo se conserva automáticamente el registro más completo (y el ya limpiado con IA).
          </p>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm">
            <input
              type="checkbox"
              checked={incluirMismaEmpresa}
              onChange={(e) => setIncluirMismaEmpresa(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500"
            />
            <span>
              <span className="font-medium">Incluir también varios correos de la misma empresa</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Actívalo si solo quieres quedarte con un único contacto por cada empresa.
              </span>
            </span>
          </label>

          {duplicadosModal.grupos.length === 0 ? (
            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
              No se han encontrado contactos duplicados con estos criterios.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge tone="warn">{duplicadosModal.idsEliminar.length} duplicados a borrar</Badge>
                <Badge tone="neutral">{duplicadosModal.grupos.length} grupos encontrados</Badge>
                <Badge tone="ok">{Math.max(0, cuentas.total - duplicadosModal.idsEliminar.length)} quedarán en la lista</Badge>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {duplicadosModal.grupos.slice(0, 30).map((g) => (
                  <div key={g.clave} className="rounded-2xl border border-white/10 bg-black/25 p-3 text-xs">
                    <div className="mb-1.5 font-semibold text-orange-200">{g.etiqueta}</div>
                    <div className="text-emerald-200">
                      Se conserva: <strong>{g.conservar.nombre || g.conservar.empresa_nombre || g.conservar.email}</strong> ({g.conservar.email})
                    </div>
                    {g.eliminar.map((e) => (
                      <div key={e.id} className="mt-0.5 text-red-200/90">
                        Se borra: {e.nombre || e.empresa_nombre || e.email} ({e.email})
                      </div>
                    ))}
                  </div>
                ))}
                {duplicadosModal.grupos.length > 30 && (
                  <p className="px-1 text-xs text-muted-foreground">
                    Mostrando los primeros 30 grupos de {duplicadosModal.grupos.length}.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={contactoBorrar !== null}
        onClose={() => { if (!borrando) setContactoBorrar(null); }}
        title="Borrar contacto"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={borrando} onClick={() => setContactoBorrar(null)}>Cancelar</Button>
            <Button variant="danger" loading={borrando} onClick={() => void confirmarBorrado()}>Sí, borrar</Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          ¿Seguro que quieres borrar a <strong className="text-foreground">{contactoBorrar?.email}</strong> de tu lista de contactos? El historial de envíos ya hechos y la lista de bajas no se borran.
        </p>
      </Modal>

      <Modal
        open={contactoBaja !== null}
        onClose={() => { if (!guardandoBaja) setContactoBaja(null); }}
        title="Dar de baja manual"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={guardandoBaja} onClick={() => setContactoBaja(null)}>Cancelar</Button>
            <Button
              variant="danger"
              icon={<Ban className="h-4 w-4" />}
              loading={guardandoBaja}
              onClick={(e) => void confirmarBaja(e)}
            >
              Confirmar baja
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void confirmarBaja(e)} className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Se añadirá <strong className="text-foreground">{contactoBaja?.email}</strong> a la lista permanente de bajas (LSSI/RGPD). No se podrá borrar desde la app ni volver a escribirle.
          </p>
          <Field label="Motivo (opcional)">
            <Input
              value={motivoBaja}
              onChange={(e) => setMotivoBaja(e.target.value)}
              maxLength={300}
              placeholder="Ej. Lo pidió por teléfono"
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
