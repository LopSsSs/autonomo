"use client";
import * as React from "react";
import { AlertTriangle, CheckCircle2, Eye, Send, ShieldAlert, Sparkles, Upload } from "lucide-react";
import { Badge, Button, Chip, ErrorBox, Field, Input, Modal, Select, Spinner, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { contarPalabras, cuerpoSinPie, normalizarEmail, renderizar, validarPlantilla } from "@/lib/campanas/plantilla";
import { trabajadorVivo, type ContactoCampana, type ModoCampana, type PlantillaCampana } from "@/lib/campanas/tipos";
import {
  PIE_LEGAL_EJEMPLO,
  cargarBajas,
  cargarContactos,
  cargarContactosPorIds,
  cargarTrabajador,
  cargarYaEnviados,
  dividirEnLotes,
  LOTE_INSERCION,
  marcarLimpiezaPendiente,
} from "./datos";
import { ModalImportarContactos, type ResultadoImportarModal } from "./modal-importar-contactos";

export type ResultadoNuevaCampana = {
  campanaId: string;
  nombre: string;
  insertados: number;
  saltados: number;
  limpiadosConIa?: boolean;
};

type EstadoLimpieza = {
  total: number;
  limpios: number;
  trabajadorActivo: boolean | null;
};

const POLL_LIMPIEZA_MS = 3_000;
const esperarMs = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms); });

type Props = {
  abierto: boolean;
  onCerrar: () => void;
  plantillas: readonly PlantillaCampana[];
  onCreada: (resultado: ResultadoNuevaCampana) => void;
};

export function ModalNuevaCampana({ abierto, onCerrar, plantillas, onCreada }: Props) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();

  const [nombre, setNombre] = React.useState("");
  const [plantillaId, setPlantillaId] = React.useState("");
  const [asunto, setAsunto] = React.useState("");
  const [cuerpo, setCuerpo] = React.useState("");
  const [modo, setModo] = React.useState<ModoCampana>("simulacion");
  const [confirmarReal, setConfirmarReal] = React.useState(false);
  const [horarioLaboral, setHorarioLaboral] = React.useState(true);
  const [topeHoraTexto, setTopeHoraTexto] = React.useState("500");
  const [permiteReenvio, setPermiteReenvio] = React.useState(false);
  // Cuántos correos enviar en esta campaña (null = todos los elegibles).
  const [cantidad, setCantidad] = React.useState<number | null>(null);
  const [limpiarIa, setLimpiarIa] = React.useState(true);

  const [abrirImportar, setAbrirImportar] = React.useState(false);
  const [archivoImportado, setArchivoImportado] = React.useState<{
    nombre: string;
    emails: Set<string>;
    procesados: number;
  } | null>(null);
  const [soloImportados, setSoloImportados] = React.useState(true);

  const [cargandoDatos, setCargandoDatos] = React.useState(false);
  const [contactos, setContactos] = React.useState<ContactoCampana[]>([]);
  const [bajas, setBajas] = React.useState<Set<string>>(() => new Set());
  const [yaEnviados, setYaEnviados] = React.useState<Set<string>>(() => new Set());

  const [guardando, setGuardando] = React.useState(false);
  const [esperandoLimpieza, setEsperandoLimpieza] = React.useState<EstadoLimpieza | null>(null);
  const [progreso, setProgreso] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const cancelarEsperaRef = React.useRef(false);
  const saltarLimpiezaRef = React.useRef(false);

  const recargarDestinatarios = React.useCallback(async () => {
    setCargandoDatos(true);
    try {
      const [cs, bs, env] = await Promise.all([
        cargarContactos(sb, empresa.id),
        cargarBajas(sb, empresa.id),
        cargarYaEnviados(sb, empresa.id),
      ]);
      setContactos(cs);
      setBajas(new Set(bs.map((b) => normalizarEmail(b.email))));
      setYaEnviados(env);
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setCargandoDatos(false);
    }
  }, [sb, empresa.id]);

  React.useEffect(() => {
    if (!abierto) return;
    const primera = plantillas[0];
    setNombre("");
    setPlantillaId(primera ? primera.id : "");
    setAsunto(primera ? primera.asunto : "");
    setCuerpo(primera ? primera.cuerpo : `Estimado {{Nombre}}:\n\n\n\n${PIE_LEGAL_EJEMPLO}`);
    setModo("simulacion");
    setConfirmarReal(false);
    setHorarioLaboral(true);
    setTopeHoraTexto("500");
    setPermiteReenvio(false);
    setCantidad(null);
    setLimpiarIa(true);
    setAbrirImportar(false);
    setArchivoImportado(null);
    setSoloImportados(true);
    setGuardando(false);
    setEsperandoLimpieza(null);
    setProgreso(null);
    setError(null);
    cancelarEsperaRef.current = false;
    saltarLimpiezaRef.current = false;

    void recargarDestinatarios();

    return () => {
      cancelarEsperaRef.current = true;
    };
  }, [abierto, plantillas, recargarDestinatarios]);

  const alImportarDesdeModal = (res: ResultadoImportarModal) => {
    setArchivoImportado({
      nombre: res.archivo,
      emails: new Set(res.emailsImportados),
      procesados: res.procesados,
    });
    setSoloImportados(true);
    setCantidad(null);
    setError(null);
    void recargarDestinatarios();
  };

  const alCambiarPlantilla = (idElegido: string) => {
    setPlantillaId(idElegido);
    if (!idElegido) return;
    const encontrada = plantillas.find((p) => p.id === idElegido);
    if (encontrada) {
      setAsunto(encontrada.asunto);
      setCuerpo(encontrada.cuerpo);
    }
  };

  const errorPlantilla = React.useMemo(() => {
    if (!asunto.trim()) return "Escribe un asunto para el correo.";
    if (asunto.trim().length > 200) return "El asunto no puede superar los 200 caracteres.";
    if (!cuerpo.trim()) return "Escribe el cuerpo del correo.";
    if (cuerpo.trim().length > 8000) return "El cuerpo no puede superar los 8.000 caracteres.";
    return validarPlantilla({ asunto, cuerpo });
  }, [asunto, cuerpo]);

  const topeHora = React.useMemo(() => {
    const n = Number(topeHoraTexto);
    if (!Number.isInteger(n) || n < 1 || n > 500) return null;
    return n;
  }, [topeHoraTexto]);

  const palabras = React.useMemo(() => contarPalabras(cuerpoSinPie(cuerpo)), [cuerpo]);

  const baseContactos = React.useMemo(() => {
    if (archivoImportado && soloImportados) {
      return contactos.filter((c) => archivoImportado.emails.has(normalizarEmail(c.email)));
    }
    return contactos;
  }, [contactos, archivoImportado, soloImportados]);

  const seleccion = React.useMemo(() => {
    const elegibles: ContactoCampana[] = [];
    let excluidosBaja = 0;
    let excluidosYaEnviado = 0;
    for (const c of baseContactos) {
      const correo = normalizarEmail(c.email);
      if (bajas.has(correo)) {
        excluidosBaja++;
        continue;
      }
      if (!permiteReenvio && yaEnviados.has(correo)) {
        excluidosYaEnviado++;
        continue;
      }
      elegibles.push(c);
    }
    return { elegibles, excluidosBaja, excluidosYaEnviado };
  }, [baseContactos, bajas, yaEnviados, permiteReenvio]);

  // Destinatarios que de verdad entran en esta campaña: los primeros «cantidad» de la lista (o todos).
  const totalElegibles = seleccion.elegibles.length;
  const aEnviar = Math.max(0, Math.min(cantidad ?? totalElegibles, totalElegibles));
  const elegidos = React.useMemo(() => seleccion.elegibles.slice(0, aEnviar), [seleccion.elegibles, aEnviar]);
  const sinLimpiarElegidos = React.useMemo(
    () => elegidos.filter((c) => c.limpieza !== "hecha").length,
    [elegidos],
  );

  const vistasPrevias = React.useMemo(() => {
    return elegidos.slice(0, 3).map((c) => {
      try {
        const res = renderizar({ asunto, cuerpo }, { nombre: c.nombre, empresa: c.empresa_nombre });
        return { contacto: c, ok: true as const, asunto: res.asunto, cuerpo: res.cuerpo };
      } catch (e: unknown) {
        return { contacto: c, ok: false as const, error: errMsg(e) };
      }
    });
  }, [elegidos, asunto, cuerpo]);

  const puedeCrear =
    puedeEscribir &&
    !cargandoDatos &&
    !guardando &&
    nombre.trim().length > 0 &&
    nombre.trim().length <= 120 &&
    errorPlantilla === null &&
    topeHora !== null &&
    elegidos.length > 0 &&
    (modo === "simulacion" || confirmarReal);

  const crearCampana = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeCrear || topeHora === null) return;
    setError(null);
    setGuardando(true);
    cancelarEsperaRef.current = false;
    saltarLimpiezaRef.current = false;

    try {
      let listaFinal: ContactoCampana[] = elegidos;
      let limpiadosConIa = false;

      if (limpiarIa && sinLimpiarElegidos > 0) {
        const idsPorMarcar = elegidos.filter((c) => c.limpieza === "no").map((c) => c.id);
        if (idsPorMarcar.length > 0) {
          setProgreso("Solicitando limpieza con IA…");
          await marcarLimpiezaPendiente(sb, empresa.id, idsPorMarcar);
        }

        const idsElegidos = elegidos.map((c) => c.id);
        const ordenPorId = new Map(idsElegidos.map((id, i) => [id, i]));
        setProgreso(null);
        setEsperandoLimpieza({
          total: elegidos.length,
          limpios: elegidos.length - sinLimpiarElegidos,
          trabajadorActivo: null,
        });

        while (!cancelarEsperaRef.current && !saltarLimpiezaRef.current) {
          const [actualizados, trab] = await Promise.all([
            cargarContactosPorIds(sb, empresa.id, idsElegidos),
            cargarTrabajador(sb, empresa.id).catch(() => null),
          ]);
          if (cancelarEsperaRef.current) break;

          const mapaAct = new Map(actualizados.map((c) => [c.id, c]));
          const ordenados = [...actualizados].sort(
            (a, b) => (ordenPorId.get(a.id) ?? 0) - (ordenPorId.get(b.id) ?? 0),
          );
          if (ordenados.length > 0) {
            listaFinal = ordenados;
          }
          const limpios = idsElegidos.filter((id) => mapaAct.get(id)?.limpieza === "hecha").length;
          setEsperandoLimpieza({
            total: idsElegidos.length,
            limpios,
            trabajadorActivo: trabajadorVivo(trab),
          });

          if (limpios >= idsElegidos.length) {
            limpiadosConIa = true;
            break;
          }
          await esperarMs(POLL_LIMPIEZA_MS);
        }

        setEsperandoLimpieza(null);
        if (cancelarEsperaRef.current) {
          return;
        }
      }

      setProgreso("Preparando correos renderizados…");
      const plantillaBase = { asunto: asunto.trim(), cuerpo: cuerpo.trim() };
      const enviosPreparados: {
        contacto_id: string;
        email: string;
        nombre: string;
        empresa_nombre: string;
        asunto: string;
        cuerpo: string;
        orden: number;
      }[] = [];
      let saltados = 0;

      listaFinal.forEach((c, indice) => {
        try {
          const r = renderizar(plantillaBase, { nombre: c.nombre, empresa: c.empresa_nombre });
          const asuntoOk = r.asunto.trim();
          const cuerpoOk = r.cuerpo.trim();
          if (!asuntoOk || asuntoOk.length > 200 || !cuerpoOk || cuerpoOk.length > 8000) {
            saltados++;
            return;
          }
          enviosPreparados.push({
            contacto_id: c.id,
            email: normalizarEmail(c.email),
            nombre: c.nombre.slice(0, 120),
            empresa_nombre: c.empresa_nombre.slice(0, 160),
            asunto: asuntoOk,
            cuerpo: cuerpoOk,
            orden: indice,
          });
        } catch {
          saltados++;
        }
      });

      if (enviosPreparados.length === 0) {
        throw new Error("No se ha podido renderizar ningún correo válido para los destinatarios elegidos.");
      }

      setProgreso("Creando campaña…");
      const { data: creada, error: errCamp } = await sb
        .from("campanas")
        .insert({
          empresa_id: empresa.id,
          nombre: nombre.trim().slice(0, 120),
          plantilla_id: plantillaId || null,
          asunto: plantillaBase.asunto,
          cuerpo: plantillaBase.cuerpo,
          modo,
          estado: "borrador",
          horario_laboral: horarioLaboral,
          tope_hora: topeHora,
          permite_reenvio: permiteReenvio,
        })
        .select("id")
        .single();

      if (errCamp || !creada) {
        throw new Error(errMsg(errCamp ?? "No se pudo crear la campaña."));
      }

      const campanaId = String((creada as { id: unknown }).id);
      const lotes = dividirEnLotes(enviosPreparados, LOTE_INSERCION);
      let insertados = 0;

      for (const lote of lotes) {
        const filas = lote.map((e) => ({
          ...e,
          campana_id: campanaId,
          empresa_id: empresa.id,
          estado: "pendiente",
        }));
        const { error: errLote } = await sb.from("campana_envios").insert(filas);
        if (errLote) {
          throw new Error(
            `Campaña creada (${insertados}/${enviosPreparados.length} envíos guardados), pero falló un lote: ${errMsg(errLote)}`,
          );
        }
        insertados += lote.length;
        setProgreso(`Guardando cola de envíos… ${insertados} / ${enviosPreparados.length}`);
      }

      onCreada({ campanaId, nombre: nombre.trim(), insertados, saltados, limpiadosConIa });
      onCerrar();
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setGuardando(false);
      setEsperandoLimpieza(null);
      setProgreso(null);
    }
  };

  const pctLimpieza = esperandoLimpieza && esperandoLimpieza.total > 0
    ? Math.min(100, Math.round((esperandoLimpieza.limpios / esperandoLimpieza.total) * 100))
    : 0;

  return (
    <>
      <Modal
        open={abierto && !abrirImportar}
        onClose={() => { if (!guardando) onCerrar(); }}
        title={esperandoLimpieza ? "Limpiando contactos con IA" : "Nueva campaña"}
        size="xl"
        footer={
          esperandoLimpieza ? (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  cancelarEsperaRef.current = true;
                }}
              >
                Cancelar
              </Button>
              <Button
                onClick={() => {
                  saltarLimpiezaRef.current = true;
                }}
              >
                Saltar limpieza y crear ya
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={guardando} onClick={onCerrar}>Cancelar</Button>
              <Button
                variant="primary"
                icon={limpiarIa && sinLimpiarElegidos > 0 ? <Sparkles className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                loading={guardando}
                disabled={!puedeCrear}
                onClick={(e) => void crearCampana(e)}
              >
                {limpiarIa && sinLimpiarElegidos > 0
                  ? `Limpiar con IA y crear (${elegidos.length})`
                  : `Crear campaña (${elegidos.length})`}
              </Button>
            </>
          )
        }
      >
        {esperandoLimpieza ? (
          <div className="space-y-4 py-4">
            <div className="flex items-start gap-3 rounded-2xl border border-orange-400/30 bg-orange-500/10 p-4">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 animate-pulse text-orange-300" aria-hidden />
              <div className="space-y-1 text-sm">
                <div className="font-semibold text-orange-100">
                  Normalizando nombres y empresas con IA…
                </div>
                <p className="text-orange-100/85">
                  El trabajador está limpiando los contactos en lotes. En cuanto termine, se creará la campaña «{nombre.trim()}» con los nombres corregidos y quedará lista en <strong>Campaña activa</strong> para empezar.
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Spinner className="h-3.5 w-3.5" />
                  Comprobando progreso cada 3 s…
                </span>
                <span className="num font-semibold text-foreground">
                  {esperandoLimpieza.limpios} / {esperandoLimpieza.total} ({pctLimpieza}%)
                </span>
              </div>
              <div
                className="h-3 overflow-hidden rounded-full bg-white/10"
                role="progressbar"
                aria-valuenow={pctLimpieza}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progreso de limpieza con IA"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${pctLimpieza}%`, background: "var(--grad-primario)" }}
                />
              </div>
            </div>

            {esperandoLimpieza.trabajadorActivo === false && (
              <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  El trabajador de campañas no parece estar conectado en este momento, así que la limpieza podría tardar en arrancar. Puedes esperar o pulsar «Saltar limpieza y crear ya».
                </span>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void crearCampana(e)} className="space-y-4">
            {error && (
              <div role="alert">
                <ErrorBox message={error} />
              </div>
            )}

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">Destinatarios</div>
                  <p className="text-xs text-muted-foreground">
                    Importa un Excel o CSV nuevo para esta campaña, o usa los contactos que ya tienes guardados.
                  </p>
                </div>
                <Button
                  icon={<Upload className="h-4 w-4" />}
                  disabled={guardando || !puedeEscribir}
                  onClick={() => setAbrirImportar(true)}
                >
                  Importar Excel
                </Button>
              </div>

              {archivoImportado && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden />
                    Importado «{archivoImportado.nombre}» ({archivoImportado.procesados} contactos)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip active={soloImportados} onClick={() => { setSoloImportados(true); setCantidad(null); }}>
                      Solo este Excel
                    </Chip>
                    <Chip active={!soloImportados} onClick={() => { setSoloImportados(false); setCantidad(null); }}>
                      Todos los contactos
                    </Chip>
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {cargandoDatos ? (
                  <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="h-3.5 w-3.5" /> Calculando…</span>
                ) : (
                  <>
                    <Badge tone={seleccion.elegibles.length > 0 ? "ok" : "warn"}>{seleccion.elegibles.length} elegibles</Badge>
                    <Badge tone="neutral">{baseContactos.length} en selección</Badge>
                    {seleccion.excluidosBaja > 0 && <Badge tone="bad">{seleccion.excluidosBaja} bajas excluidas</Badge>}
                    {seleccion.excluidosYaEnviado > 0 && <Badge tone="info">{seleccion.excluidosYaEnviado} ya enviados</Badge>}
                  </>
                )}
              </div>
              {!cargandoDatos && seleccion.elegibles.length === 0 && (
                <p className="mt-2 text-xs text-orange-200">
                  No hay contactos disponibles con estos filtros. Pulsa «Importar Excel» arriba o revisa la casilla «Permitir reenvío».
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Nombre de la campaña" error={nombre.length > 120 ? "Máximo 120 caracteres." : null}>
                <Input
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  maxLength={120}
                  placeholder="Ej. Seguro decenal · enero"
                  required
                />
              </Field>
              <Field label="Plantilla base">
                <Select value={plantillaId} onChange={(e) => alCambiarPlantilla(e.target.value)}>
                  <option value="">Escribir desde cero</option>
                  {plantillas.map((p) => (
                    <option key={p.id} value={p.id}>{p.nombre}</option>
                  ))}
                </Select>
              </Field>
            </div>

            <Field label="Asunto (editable)">
              <Input
                value={asunto}
                onChange={(e) => setAsunto(e.target.value)}
                maxLength={200}
                placeholder="Ej. Colaboración en obra nueva · {{Empresa}}"
                required
              />
            </Field>

            <Field
              label="Cuerpo del correo (texto plano · editable)"
              hint={`Variables permitidas: {{Nombre}} y {{Empresa}}. Pie legal obligatorio con «indicando BAJA». ${palabras} palabras (sin pie legal).`}
            >
              <Textarea
                rows={7}
                value={cuerpo}
                onChange={(e) => setCuerpo(e.target.value)}
                maxLength={8000}
                required
              />
            </Field>

            {errorPlantilla && (
              <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>{errorPlantilla}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-3">
              <Field label="Modo de envío">
                <Select
                  value={modo}
                  onChange={(e) => {
                    const v = e.target.value as ModoCampana;
                    setModo(v);
                    if (v === "simulacion") setConfirmarReal(false);
                  }}
                >
                  <option value="simulacion">Simulación (recomendado primero)</option>
                  <option value="real">Real (envía correos de verdad)</option>
                </Select>
              </Field>
              <Field label={`Tope por hora: ${topeHora ?? 500} correos`} error={topeHora === null ? "Debe ser un entero entre 1 y 500." : null}>
                <input
                  type="range"
                  min={1}
                  max={500}
                  step={1}
                  value={topeHora ?? 500}
                  onChange={(e) => setTopeHoraTexto(e.target.value)}
                  aria-label="Tope de correos por hora"
                  className="h-9 w-full cursor-pointer accent-orange-500"
                />
              </Field>
              <div className="flex flex-col justify-center gap-2 pt-2 text-sm sm:pt-5">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={horarioLaboral}
                    onChange={(e) => setHorarioLaboral(e.target.checked)}
                    className="h-4 w-4 accent-orange-500"
                  />
                  <span>Solo horario laboral</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={permiteReenvio}
                    onChange={(e) => setPermiteReenvio(e.target.checked)}
                    className="h-4 w-4 accent-orange-500"
                  />
                  <span>Permitir reenvío</span>
                </label>
              </div>
              {totalElegibles > 0 && (
                <div className="sm:col-span-3">
                  <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium">Correos a enviar en esta campaña</span>
                    <span className="num font-semibold text-orange-200">
                      {aEnviar} de {totalElegibles}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={Math.max(1, totalElegibles)}
                    step={1}
                    value={Math.max(1, aEnviar)}
                    disabled={totalElegibles <= 1}
                    onChange={(e) => setCantidad(Number(e.target.value))}
                    aria-label="Cantidad de correos a enviar en esta campaña"
                    className="h-9 w-full cursor-pointer accent-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Se envían los primeros de la lista, por orden. Los que queden fuera no se tocan y podrás usarlos en otra campaña.
                  </p>
                </div>
              )}
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Horario laboral (Europe/Madrid): lunes a viernes, de 9:00 a 14:00 y de 16:00 a 19:30. Se crea lista para empezar y siempre enviará primero 10 correos para tu revisión.
              </p>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-sm">
              <input
                type="checkbox"
                checked={limpiarIa}
                onChange={(e) => setLimpiarIa(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500"
              />
              <span>
                <span className="inline-flex flex-wrap items-center gap-1.5 font-medium">
                  <Sparkles className="h-3.5 w-3.5 text-orange-300" aria-hidden />
                  Limpiar nombres con IA
                  {elegidos.length > 0 && (
                    <Badge tone={sinLimpiarElegidos > 0 ? "warn" : "ok"}>
                      {sinLimpiarElegidos > 0 ? `${sinLimpiarElegidos} por limpiar` : "Todos limpios"}
                    </Badge>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Normaliza mayúsculas, nombres y empresas antes de generar los correos (conservando el original). Cuando termine, la campaña se abrirá automáticamente en «Campaña activa» lista para empezar.
                </span>
              </span>
            </label>

            {modo === "real" && (
              <div className="rounded-2xl border border-orange-400/40 bg-orange-500/10 p-4 text-sm">
                <div className="mb-2 flex items-center gap-2 font-semibold text-orange-200">
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
                  <span>Doble cerrojo de modo real</span>
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 text-orange-100/90">
                  <input
                    type="checkbox"
                    checked={confirmarReal}
                    onChange={(e) => setConfirmarReal(e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-orange-500"
                  />
                  <span>
                    Confirmo que esta campaña es <strong>REAL</strong> y enviará correos a clientes cuando la inicie y el trabajador tenga <code>LIVE_SEND=true</code>.
                  </span>
                </label>
              </div>
            )}

            {!cargandoDatos && vistasPrevias.length > 0 && (
              <div>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Eye className="h-4 w-4 text-orange-300" aria-hidden />
                  <span>Vista previa exacta de los {vistasPrevias.length} primeros</span>
                </div>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                  {vistasPrevias.map((vp) => (
                    <div key={vp.contacto.id} className="rounded-2xl border border-white/10 bg-black/25 p-3.5 text-xs leading-relaxed">
                      <div className="truncate font-semibold text-foreground">{vp.contacto.nombre || vp.contacto.empresa_nombre || vp.contacto.email}</div>
                      <div className="mb-2 truncate text-muted-foreground">Para: {vp.contacto.email}</div>
                      {vp.ok ? (
                        <>
                          <div className="mb-2 border-b border-white/10 pb-1.5 font-medium text-orange-200">{vp.asunto}</div>
                          <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-sans text-muted-foreground">{vp.cuerpo}</pre>
                        </>
                      ) : (
                        <p role="alert" className="text-red-300">Se saltará este contacto: {vp.error}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {progreso && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Spinner className="h-4 w-4" />
                <span>{progreso}</span>
              </div>
            )}
          </form>
        )}
      </Modal>

      <ModalImportarContactos
        abierto={abrirImportar}
        onCerrar={() => setAbrirImportar(false)}
        onImportado={alImportarDesdeModal}
        mostrarLimpiezaIa={false}
      />
    </>
  );
}
