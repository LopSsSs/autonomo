"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Mail,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Tabs, Textarea } from "@/components/glass";
import { SoloEscritura } from "@/components/solo-escritura";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { descargarBlob } from "@/lib/export/descarga";
import { eur, nombreArchivoSeguro, sumarDias } from "@/lib/utils";
import { guardarBorrador, mensajeError, type CabeceraForm } from "@/features/facturacion/datos";
import type { Tercero } from "@/features/facturacion/tipos";
import { listarAdjuntosCliente, type ArchivoAdjunto } from "@/lib/adjuntos/storage";
import {
  TARIFAS_FABRICA,
  TIPOS_CONSTRUCCION,
  calcularPresupuesto,
  construirLineasFacturacion,
  construirNotasFacturacion,
  ejemploReferenciaMungia,
  entradaInicial,
} from "@/lib/presupuestos/calculo";
import { cargarTarifas, guardarTarifas, restaurarTarifas } from "@/lib/presupuestos/storage";
import type {
  CoberturaId,
  EntradaPresupuesto,
  MisionOctId,
  ModoPresupuesto,
  TarifasConfig,
  TipoControlObra,
} from "@/lib/presupuestos/tipos";
import type { DatosExtraidosCotizador } from "@/app/api/presupuestos/extraer/route";
import { ModalTarifas } from "./modal-tarifas";

type CorreoResumen = {
  id: string;
  de_nombre: string | null;
  de_email: string;
  asunto: string | null;
  texto: string | null;
  fecha: string | null;
  created_at: string;
};

function leerNum(v: string): number {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function archivoABase64(file: File): Promise<string> {
  return new Promise((ok, ko) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result ?? "");
      const idx = s.indexOf(",");
      ok(idx >= 0 ? s.slice(idx + 1) : s);
    };
    fr.onerror = () => ko(fr.error);
    fr.readAsDataURL(file);
  });
}

export function CotizadorView() {
  const { empresa } = useEmpresa();
  const sb = useSupabase();
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pdfInputRef = React.useRef<HTMLInputElement | null>(null);
  const autoCargadoRef = React.useRef<string | null>(null);

  const [tarifas, setTarifas] = React.useState<TarifasConfig>(TARIFAS_FABRICA);
  const [entrada, setEntrada] = React.useState<EntradaPresupuesto>(() => entradaInicial(TARIFAS_FABRICA));
  const [clientes, setClientes] = React.useState<Tercero[]>([]);
  const [correos, setCorreos] = React.useState<CorreoResumen[]>([]);
  const [correoSelId, setCorreoSelId] = React.useState("");
  const [pdfsActivos, setPdfsActivos] = React.useState<ArchivoAdjunto[]>([]);
  const [analizando, setAnalizando] = React.useState(false);
  const [estadoAuto, setEstadoAuto] = React.useState<string | null>(null);

  const [modalTarifas, setModalTarifas] = React.useState(false);
  const [generandoPdf, setGenerandoPdf] = React.useState(false);
  const [guardandoDoc, setGuardandoDoc] = React.useState(false);

  // Cargar tarifas guardadas en localStorage
  React.useEffect(() => {
    const t = cargarTarifas(empresa.id);
    setTarifas(t);
    setEntrada(entradaInicial(t));
  }, [empresa.id]);

  // Cargar clientes y últimos correos recibidos de Campañas
  React.useEffect(() => {
    let vivo = true;
    (async () => {
      const [cRes, rRes] = await Promise.all([
        sb
          .from("terceros")
          .select("*")
          .in("tipo", ["cliente", "ambos"])
          .eq("activo", true)
          .order("nombre", { ascending: true })
          .limit(500),
        sb
          .from("campana_respuestas")
          .select("id,de_nombre,de_email,asunto,texto,fecha,created_at")
          .eq("empresa_id", empresa.id)
          .neq("clasificacion", "baja")
          .neq("clasificacion", "automatico")
          .order("created_at", { ascending: false })
          .limit(150),
      ]);
      if (!vivo) return;
      if (cRes.data) setClientes(cRes.data as Tercero[]);
      if (rRes.data) setCorreos(rRes.data as CorreoResumen[]);
    })();
    return () => {
      vivo = false;
    };
  }, [sb, empresa.id]);

  const res = React.useMemo(() => calcularPresupuesto(entrada), [entrada]);

  const aplicarExtraccion = React.useCallback((datos: DatosExtraidosCotizador) => {
    setEntrada((prev) => {
      const pr = datos.promotor ?? {};
      const ob = datos.obra ?? {};
      const sugeridas = new Set(datos.misionesSugeridas ?? []);
      const tipoValido = TIPOS_CONSTRUCCION.find((t) => t === ob.tipoConstruccion);

      return {
        ...prev,
        promotor: {
          ...prev.promotor,
          nombre: pr.nombre || prev.promotor.nombre,
          nif: pr.nif || prev.promotor.nif,
          direccion: pr.direccion || prev.promotor.direccion,
          localidad: pr.localidad || prev.promotor.localidad,
          personaContacto: pr.personaContacto || prev.promotor.personaContacto,
          telefono: pr.telefono || prev.promotor.telefono,
          email: pr.email || prev.promotor.email,
        },
        obra: {
          ...prev.obra,
          tipoConstruccion: tipoValido ?? prev.obra.tipoConstruccion,
          construccion: ob.construccion || prev.obra.construccion,
          tipoControl: ob.tipoControl ?? prev.obra.tipoControl,
          direccion: ob.direccion || prev.obra.direccion,
          localidad: ob.localidad || prev.obra.localidad,
          coordenadasGps: ob.coordenadasGps || prev.obra.coordenadasGps,
          numViviendas: typeof ob.numViviendas === "number" && ob.numViviendas > 0 ? ob.numViviendas : prev.obra.numViviendas,
          numPlantasSobreRasante:
            typeof ob.numPlantasSobreRasante === "number" && ob.numPlantasSobreRasante > 0
              ? ob.numPlantasSobreRasante
              : prev.obra.numPlantasSobreRasante,
          superficieSobreRasante:
            typeof ob.superficieSobreRasante === "number" && ob.superficieSobreRasante > 0
              ? ob.superficieSobreRasante
              : prev.obra.superficieSobreRasante,
          numSotanos: typeof ob.numSotanos === "number" && ob.numSotanos >= 0 ? ob.numSotanos : prev.obra.numSotanos,
          superficieBajoRasante:
            typeof ob.superficieBajoRasante === "number" && ob.superficieBajoRasante >= 0
              ? ob.superficieBajoRasante
              : prev.obra.superficieBajoRasante,
          sumaAsegurada: typeof ob.sumaAsegurada === "number" && ob.sumaAsegurada > 0 ? ob.sumaAsegurada : prev.obra.sumaAsegurada,
          estudioGeotecnico: typeof ob.estudioGeotecnico === "boolean" ? ob.estudioGeotecnico : prev.obra.estudioGeotecnico,
          pendienteSuperior15: typeof ob.pendienteSuperior15 === "boolean" ? ob.pendienteSuperior15 : prev.obra.pendienteSuperior15,
          materialesInnovadores: typeof ob.materialesInnovadores === "boolean" ? ob.materialesInnovadores : prev.obra.materialesInnovadores,
        },
        misionesOct: prev.misionesOct.map((m) => (sugeridas.has(m.id) ? { ...m, activa: true } : m)),
      };
    });
  }, []);

  const ejecutarExtraccion = React.useCallback(
    async (payload: {
      textoCorreo?: string;
      deNombre?: string;
      deEmail?: string;
      asunto?: string;
      rutasStorage?: string[];
      pdfsBase64?: { nombre: string; base64: string }[];
    }) => {
      setAnalizando(true);
      try {
        const r = await fetch("/api/presupuestos/extraer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = (await r.json()) as {
          motor?: string;
          pdfsAnalizados?: number;
          datos?: DatosExtraidosCotizador;
          error?: string;
        };
        if (!r.ok || !json.datos) throw new Error(json.error || "No se pudo extraer la información");
        aplicarExtraccion(json.datos);
        const msg =
          json.datos.resumen ||
          `Autorrelleno completado (${json.pdfsAnalizados ?? 0} PDFs analizados · ${json.motor === "gemini" ? "IA" : "local"}).`;
        setEstadoAuto(msg);
        toast.ok("Datos autorrellenados automáticamente");
      } catch (e) {
        toast.error(`Error en autorrelleno: ${mensajeError(e)}`);
      } finally {
        setAnalizando(false);
      }
    },
    [aplicarExtraccion, toast],
  );

  const seleccionarCorreo = React.useCallback(
    async (respuestaId: string, listaCorreos?: CorreoResumen[], listaClientes?: Tercero[]) => {
      setCorreoSelId(respuestaId);
      if (!respuestaId) {
        setPdfsActivos([]);
        setEstadoAuto(null);
        return;
      }
      const c = (listaCorreos ?? correos).find((x) => x.id === respuestaId);
      if (!c) return;

      // Buscar si ya existe como cliente en terceros
      const clienteMatch = (listaClientes ?? clientes).find(
        (cli) => cli.email && cli.email.trim().toLowerCase() === c.de_email.trim().toLowerCase(),
      );

      setEntrada((p) => ({
        ...p,
        promotor: {
          ...p.promotor,
          terceroId: clienteMatch?.id ?? p.promotor.terceroId,
          nombre: clienteMatch?.nombre || c.de_nombre || p.promotor.nombre,
          nif: clienteMatch?.nif || p.promotor.nif,
          direccion: clienteMatch?.direccion || p.promotor.direccion,
          localidad: clienteMatch ? [clienteMatch.cp, clienteMatch.ciudad, clienteMatch.provincia].filter(Boolean).join(" ") : p.promotor.localidad,
          personaContacto: c.de_nombre || p.promotor.personaContacto,
          telefono: clienteMatch?.telefono || p.promotor.telefono,
          email: c.de_email,
        },
      }));

      setAnalizando(true);
      setEstadoAuto("Descargando PDFs del correo y analizando datos…");
      try {
        const resAdj = await fetch(
          `/api/campanas/adjuntos?respuestaId=${encodeURIComponent(c.id)}&sincronizar=1`,
          { cache: "no-store" },
        );
        const dataAdj = (await resAdj.json()) as { archivos?: ArchivoAdjunto[] };
        const adjCorreo = dataAdj.archivos ?? [];
        const adjCliente = clienteMatch ? await listarAdjuntosCliente(sb, empresa.id, clienteMatch.id) : [];

        const mapa = new Map<string, ArchivoAdjunto>();
        for (const a of [...adjCorreo, ...adjCliente]) mapa.set(a.nombre, a);
        const todos = [...mapa.values()];
        setPdfsActivos(todos);

        await ejecutarExtraccion({
          textoCorreo: c.texto ?? "",
          deNombre: c.de_nombre ?? "",
          deEmail: c.de_email,
          asunto: c.asunto ?? "",
          rutasStorage: todos.map((a) => a.ruta),
        });
      } catch (e) {
        setAnalizando(false);
        toast.error(mensajeError(e));
      }
    },
    [correos, clientes, sb, empresa.id, ejecutarExtraccion, toast],
  );

  const seleccionarCliente = React.useCallback(
    async (terceroId: string, listaClientes?: Tercero[], listaCorreos?: CorreoResumen[]) => {
      if (!terceroId) {
        setEntrada((p) => ({ ...p, promotor: { ...p.promotor, terceroId: null } }));
        return;
      }
      const c = (listaClientes ?? clientes).find((x) => x.id === terceroId);
      if (!c) return;
      const loc = [c.cp, c.ciudad, c.provincia].filter(Boolean).join(" ");
      setEntrada((p) => ({
        ...p,
        promotor: {
          ...p.promotor,
          terceroId: c.id,
          nombre: c.nombre,
          nif: c.nif ?? "",
          direccion: c.direccion ?? "",
          localidad: loc,
          telefono: c.telefono ?? "",
          email: c.email ?? "",
        },
      }));

      // Buscar PDFs guardados del cliente y el último correo suyo para autorrellenar la obra
      setAnalizando(true);
      setEstadoAuto("Leyendo PDFs del cliente para autorrellenar la obra…");
      try {
        const adj = await listarAdjuntosCliente(sb, empresa.id, c.id);
        setPdfsActivos(adj);
        const correoCliente = c.email
          ? (listaCorreos ?? correos).find((r) => r.de_email.trim().toLowerCase() === c.email?.trim().toLowerCase())
          : undefined;

        if (adj.length > 0 || correoCliente) {
          await ejecutarExtraccion({
            textoCorreo: correoCliente?.texto ?? "",
            deNombre: c.nombre,
            deEmail: c.email ?? "",
            asunto: correoCliente?.asunto ?? "",
            rutasStorage: adj.map((a) => a.ruta),
          });
        } else {
          setEstadoAuto("Datos fiscales del cliente cargados (sin PDFs guardados todavía).");
          setAnalizando(false);
        }
      } catch {
        setAnalizando(false);
      }
    },
    [clientes, correos, sb, empresa.id, ejecutarExtraccion],
  );

  // Auto-disparo si llegamos desde ?respuestaId=... o ?clienteId=...
  React.useEffect(() => {
    const respParam = searchParams.get("respuestaId");
    const cliParam = searchParams.get("clienteId");
    const clave = `${respParam ?? ""}|${cliParam ?? ""}`;
    if (!respParam && !cliParam) return;
    if (autoCargadoRef.current === clave) return;

    if (respParam && correos.length > 0) {
      autoCargadoRef.current = clave;
      void seleccionarCorreo(respParam, correos, clientes);
    } else if (!respParam && cliParam && clientes.length > 0) {
      autoCargadoRef.current = clave;
      void seleccionarCliente(cliParam, clientes, correos);
    }
  }, [searchParams, correos, clientes, seleccionarCorreo, seleccionarCliente]);

  async function subirPdfParaAutorrelleno(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("El PDF supera 10 MB");
      return;
    }
    setEstadoAuto(`Analizando ${file.name}…`);
    try {
      const base64 = await archivoABase64(file);
      await ejecutarExtraccion({
        deNombre: entrada.promotor.nombre,
        deEmail: entrada.promotor.email,
        pdfsBase64: [{ nombre: file.name, base64 }],
      });
    } catch (err) {
      toast.error(mensajeError(err));
    }
  }

  function actualizarTarifas(nueva: TarifasConfig) {
    guardarTarifas(empresa.id, nueva);
    setTarifas(nueva);
    setEntrada((p) => ({
      ...p,
      tasaBasePct: nueva.tasaBasePct,
      primaMinima: nueva.primaMinima,
      impuestosPct: nueva.impuestosPct,
      gastosTecnicos: nueva.gastosTecnicos,
      gastosNotariales: nueva.gastosNotariales,
      franquiciaPct: nueva.franquiciaPct,
      franquiciaMax: nueva.franquiciaMax,
      primerPagoPct: nueva.primerPagoPct,
      octMisionE: nueva.octMisionEBase,
      octRecargoSinInicio: nueva.octRecargoSinInicio,
      octIvaPct: nueva.octIvaPct,
      obra: { ...p.obra, compania: nueva.companiaDefecto },
      misionesOct: p.misionesOct.map((m) => ({ ...m, precioUnitario: nueva.octPreciosMisiones[m.id] })),
    }));
    toast.ok("Tarifas y marca actualizadas");
  }

  function toggleCobertura(id: CoberturaId) {
    setEntrada((p) => ({
      ...p,
      coberturas: p.coberturas.map((c) => (c.id === id ? { ...c, activa: !c.activa } : c)),
    }));
  }

  function cambiarTasaCobertura(id: CoberturaId, tasaPct: number) {
    setEntrada((p) => ({
      ...p,
      coberturas: p.coberturas.map((c) => (c.id === id ? { ...c, tasaPct } : c)),
    }));
  }

  function toggleMision(id: MisionOctId) {
    setEntrada((p) => ({
      ...p,
      misionesOct: p.misionesOct.map((m) => (m.id === id ? { ...m, activa: !m.activa } : m)),
    }));
  }

  function cambiarMision(id: MisionOctId, campo: "cantidad" | "precioUnitario", valor: number) {
    setEntrada((p) => ({
      ...p,
      misionesOct: p.misionesOct.map((m) => (m.id === id ? { ...m, [campo]: valor } : m)),
    }));
  }

  async function descargarPdf() {
    setGenerandoPdf(true);
    try {
      const { generarPdfPresupuestoDecenal } = await import("@/lib/pdf/presupuesto-decenal-pdf");
      const blob = await generarPdfPresupuestoDecenal(entrada, res, tarifas, empresa);
      const ref = entrada.modo === "oct" ? entrada.refOct : entrada.refDecenal;
      const clienteSlug = entrada.promotor.nombre || entrada.obra.localidad || "propuesta";
      const nombre = `${nombreArchivoSeguro(`Presupuesto_${ref}_${clienteSlug}`)}.pdf`;
      descargarBlob(blob, nombre);
      toast.ok("PDF generado y descargado");
    } catch (e) {
      toast.error(`No se pudo generar el PDF: ${mensajeError(e)}`);
    } finally {
      setGenerandoPdf(false);
    }
  }

  async function guardarEnFacturacion() {
    setGuardandoDoc(true);
    try {
      const lineas = construirLineasFacturacion(entrada, res);
      if (!lineas.length) {
        toast.error("Añade al menos un importe para guardar el presupuesto");
        return;
      }
      const cab: CabeceraForm = {
        tipo: "presupuesto",
        tercero_id: entrada.promotor.terceroId,
        proyecto_id: null,
        fecha_emision: entrada.fecha,
        fecha_vencimiento: sumarDias(entrada.fecha, entrada.validezDias || 30),
        forma_pago: res.incluyeDecenal && res.decenal.pagoFraccionado ? "Pago fraccionado (30% / 70%)" : "Transferencia bancaria",
        iban_cobro: empresa.iban ?? "",
        notas: construirNotasFacturacion(entrada, res),
        documento_origen_id: null,
        rectifica_a_id: null,
        motivo_rectificacion: "",
        es_simplificada: false,
        tipo_rectificativa: "I",
      };
      const id = await guardarBorrador(sb, empresa.id, null, cab, lineas, false);
      toast.ok("Presupuesto guardado en Facturación como borrador");
      router.push(`/facturacion/${id}`);
    } catch (e) {
      toast.error(`Error al guardar en Facturación: ${mensajeError(e)}`);
    } finally {
      setGuardandoDoc(false);
    }
  }

  return (
    <div className="min-w-0 max-w-full space-y-5">
      <PageHeader
        title="Cotizador Decenal + OCT"
        subtitle="Elige un correo, un cliente o un PDF y se autorrellena automáticamente"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              icon={<Sparkles className="h-4 w-4" />}
              onClick={() => {
                setEntrada(ejemploReferenciaMungia(tarifas));
                setPdfsActivos([]);
                setEstadoAuto(null);
                toast.ok("Ejemplo de referencia cargado (Mungia · 200.000 €)");
              }}
            >
              Ejemplo Mungia
            </Button>
            <Button
              variant="ghost"
              icon={<RotateCcw className="h-4 w-4" />}
              onClick={() => {
                setEntrada(entradaInicial(tarifas));
                setCorreoSelId("");
                setPdfsActivos([]);
                setEstadoAuto(null);
              }}
            >
              Nuevo
            </Button>
            <Button icon={<Settings2 className="h-4 w-4" />} onClick={() => setModalTarifas(true)}>
              Tarifas y marca
            </Button>
          </div>
        }
      />

      {/* PANEL AUTORRELLENO AUTOMÁTICO */}
      <Card className="min-w-0 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Wand2 className="h-4 w-4 shrink-0 text-naranja-300" />
            <h2 className="text-sm font-semibold">Autorrelleno automático desde correo, cliente o PDF</h2>
          </div>
          {analizando && (
            <Badge tone="warn">
              <Spinner className="h-3 w-3" /> Analizando…
            </Badge>
          )}
        </div>

        <div className="grid min-w-0 gap-3 md:grid-cols-3">
          <Field label="1. Desde un correo recibido" className="min-w-0">
            <Select
              className="w-full min-w-0 max-w-full"
              value={correoSelId}
              disabled={analizando}
              onChange={(e) => void seleccionarCorreo(e.target.value)}
            >
              <option value="">— Elegir correo electrónico —</option>
              {correos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.de_nombre ? `${c.de_nombre} (${c.de_email})` : c.de_email}
                  {c.asunto ? ` · ${c.asunto.slice(0, 35)}` : ""}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="2. Desde un cliente guardado" className="min-w-0">
            <Select
              className="w-full min-w-0 max-w-full"
              value={entrada.promotor.terceroId ?? ""}
              disabled={analizando}
              onChange={(e) => void seleccionarCliente(e.target.value)}
            >
              <option value="">— Elegir cliente (carga sus PDFs) —</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.nif ? `(${c.nif})` : ""}
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex flex-col justify-end">
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => void subirPdfParaAutorrelleno(e)}
            />
            <Button
              className="w-full justify-center"
              icon={<Upload className="h-4 w-4" />}
              loading={analizando}
              onClick={() => pdfInputRef.current?.click()}
            >
              Subir PDF y rellenar todo
            </Button>
          </div>
        </div>

        {(estadoAuto || pdfsActivos.length > 0) && (
          <div className="space-y-2 rounded-2xl border border-white/10 bg-black/20 p-3 text-xs">
            {estadoAuto && (
              <div className="flex items-center gap-2 text-orange-100">
                <Mail className="h-3.5 w-3.5 shrink-0 text-naranja-300" />
                <span>{estadoAuto}</span>
              </div>
            )}
            {pdfsActivos.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {pdfsActivos.map((a) => (
                  <a
                    key={a.ruta}
                    href={a.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1 text-[11px] hover:bg-white/15"
                  >
                    <FileText className="h-3 w-3 text-naranja-300" />
                    <span className="max-w-[14rem] truncate">{a.nombre}</span>
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      <Tabs<ModoPresupuesto>
        value={entrada.modo}
        onChange={(modo) => setEntrada((p) => ({ ...p, modo }))}
        items={[
          { id: "combinado", label: "Combinado (Decenal + OCT)" },
          { id: "decenal", label: "Solo Seguro Decenal" },
          { id: "oct", label: "Solo OCT" },
        ]}
      />

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        {/* COLUMNA IZQUIERDA: FORMULARIO */}
        <div className="min-w-0 space-y-5">
          {/* 1. Promotor y referencias */}
          <div className="glass min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-naranja-300" />
                <h2 className="text-base font-semibold">1. Promotor / Tomador y referencias</h2>
              </div>
              <Badge tone="info">Editable</Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Razón social / Tomador" className="sm:col-span-2">
                <Input
                  placeholder="Ej. Construcciones Ejemplo S.L."
                  value={entrada.promotor.nombre}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, nombre: e.target.value } }))}
                />
              </Field>
              <Field label="NIF / CIF">
                <Input
                  placeholder="B12345678"
                  value={entrada.promotor.nif}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, nif: e.target.value } }))}
                />
              </Field>
              <Field label="Dirección fiscal">
                <Input
                  placeholder="Calle / Polígono"
                  value={entrada.promotor.direccion}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, direccion: e.target.value } }))}
                />
              </Field>
              <Field label="Localidad / Provincia">
                <Input
                  placeholder="Málaga"
                  value={entrada.promotor.localidad}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, localidad: e.target.value } }))}
                />
              </Field>
              <Field label="Persona de contacto">
                <Input
                  placeholder="Nombre y apellidos"
                  value={entrada.promotor.personaContacto}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, personaContacto: e.target.value } }))}
                />
              </Field>
              <Field label="Teléfono">
                <Input
                  placeholder="600 000 000"
                  value={entrada.promotor.telefono}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, telefono: e.target.value } }))}
                />
              </Field>
              <Field label="Email">
                <Input
                  type="email"
                  placeholder="contacto@promotora.es"
                  value={entrada.promotor.email}
                  onChange={(e) => setEntrada((p) => ({ ...p, promotor: { ...p.promotor, email: e.target.value } }))}
                />
              </Field>
              <Field label="Fecha propuesta">
                <Input type="date" value={entrada.fecha} onChange={(e) => setEntrada((p) => ({ ...p, fecha: e.target.value }))} />
              </Field>
              {res.incluyeDecenal && (
                <Field label="Ref. Decenal">
                  <Input value={entrada.refDecenal} onChange={(e) => setEntrada((p) => ({ ...p, refDecenal: e.target.value }))} />
                </Field>
              )}
              {res.incluyeOct && (
                <Field label="Ref. OCT">
                  <Input value={entrada.refOct} onChange={(e) => setEntrada((p) => ({ ...p, refOct: e.target.value }))} />
                </Field>
              )}
            </div>
          </div>

          {/* 2. Datos de la obra */}
          <div className="glass min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-naranja-300" />
              <h2 className="text-base font-semibold">2. Datos técnicos de la obra</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tipo de construcción">
                <Select
                  value={entrada.obra.tipoConstruccion}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, tipoConstruccion: e.target.value } }))}
                >
                  {TIPOS_CONSTRUCCION.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tipo de control">
                <Select
                  value={entrada.obra.tipoControl}
                  onChange={(e) =>
                    setEntrada((p) => ({ ...p, obra: { ...p.obra, tipoControl: e.target.value as TipoControlObra } }))
                  }
                >
                  <option value="con_oct_inicio">Obra controlada desde el inicio por OCT (pago 30/70)</option>
                  <option value="sin_control_inicio">Obra empezada / acabada sin control desde inicio (pago único)</option>
                </Select>
              </Field>
              <Field label="Descripción construcción">
                <Input
                  value={entrada.obra.construccion}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, construccion: e.target.value } }))}
                  placeholder="VIVIENDA UNIFAMILIAR AISLADA"
                />
              </Field>
              <Field label="Suma Asegurada / Valoración (€)" hint="PEC + honorarios técnicos + licencias e impuestos">
                <Input
                  type="number"
                  step="5000"
                  value={entrada.obra.sumaAsegurada}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, sumaAsegurada: leerNum(e.target.value) } }))}
                />
              </Field>
              <Field label="Dirección de la obra">
                <Input
                  value={entrada.obra.direccion}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, direccion: e.target.value } }))}
                  placeholder="Calle / Parcela"
                />
              </Field>
              <Field label="Localidad / Provincia obra">
                <Input
                  value={entrada.obra.localidad}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, localidad: e.target.value } }))}
                  placeholder="Municipio, Provincia"
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Field label="Nº Viviendas">
                <Input
                  type="number"
                  min={1}
                  value={entrada.obra.numViviendas}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, numViviendas: Math.max(1, leerNum(e.target.value)) } }))}
                />
              </Field>
              <Field label="Plantas s/r">
                <Input
                  type="number"
                  min={1}
                  value={entrada.obra.numPlantasSobreRasante}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, numPlantasSobreRasante: Math.max(1, leerNum(e.target.value)) } }))}
                />
              </Field>
              <Field label="Superf. s/r (m²)">
                <Input
                  type="number"
                  min={0}
                  value={entrada.obra.superficieSobreRasante}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, superficieSobreRasante: leerNum(e.target.value) } }))}
                />
              </Field>
              <Field label="Nº Sótanos">
                <Input
                  type="number"
                  min={0}
                  value={entrada.obra.numSotanos}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, numSotanos: Math.max(0, leerNum(e.target.value)) } }))}
                />
              </Field>
              <Field label="Superf. b/r (m²)">
                <Input
                  type="number"
                  min={0}
                  value={entrada.obra.superficieBajoRasante}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, superficieBajoRasante: leerNum(e.target.value) } }))}
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Compañía aseguradora">
                <Input
                  value={entrada.obra.compania}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, compania: e.target.value } }))}
                />
              </Field>
              <Field label="Coordenadas GPS (opcional, para OCT)">
                <Input
                  placeholder="43.366784, -2.825198"
                  value={entrada.obra.coordenadasGps}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, coordenadasGps: e.target.value } }))}
                />
              </Field>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={entrada.obra.estudioGeotecnico}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, estudioGeotecnico: e.target.checked } }))}
                  className="h-4 w-4 accent-orange-500"
                />
                Estudio geotécnico realizado
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={entrada.obra.pendienteSuperior15}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, pendienteSuperior15: e.target.checked } }))}
                  className="h-4 w-4 accent-orange-500"
                />
                Pendiente del terreno &gt; 15%
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={entrada.obra.materialesInnovadores}
                  onChange={(e) => setEntrada((p) => ({ ...p, obra: { ...p.obra, materialesInnovadores: e.target.checked } }))}
                  className="h-4 w-4 accent-orange-500"
                />
                Materiales innovadores
              </label>
            </div>
          </div>

          {/* 3. Seguro Decenal */}
          {res.incluyeDecenal && (
            <div className="glass min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-naranja-300" />
                  <h2 className="text-base font-semibold">3. Seguro Decenal de Daños</h2>
                </div>
                {res.decenal.aplicaPrimaMinima ? (
                  <Badge tone="warn">Aplica prima mínima ({eur(entrada.primaMinima)})</Badge>
                ) : (
                  <Badge tone="ok">Calculado por tasa ({res.decenal.tasaTotalPct.toFixed(2)}%)</Badge>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Tasa base (%)">
                  <Input
                    type="number"
                    step="0.01"
                    value={entrada.tasaBasePct}
                    onChange={(e) => setEntrada((p) => ({ ...p, tasaBasePct: leerNum(e.target.value) }))}
                  />
                </Field>
                <Field label="Prima mínima (€)">
                  <Input
                    type="number"
                    step="50"
                    value={entrada.primaMinima}
                    onChange={(e) => setEntrada((p) => ({ ...p, primaMinima: leerNum(e.target.value) }))}
                  />
                </Field>
                <Field label="Impuestos IPS (%)">
                  <Input
                    type="number"
                    step="0.01"
                    value={entrada.impuestosPct}
                    onChange={(e) => setEntrada((p) => ({ ...p, impuestosPct: leerNum(e.target.value) }))}
                  />
                </Field>
                <Field label="Gastos notariales (€)">
                  <Input
                    type="number"
                    step="5"
                    value={entrada.gastosNotariales}
                    onChange={(e) => setEntrada((p) => ({ ...p, gastosNotariales: leerNum(e.target.value) }))}
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Coberturas adicionales opcionales</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {entrada.coberturas.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2"
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={c.activa}
                          onChange={() => toggleCobertura(c.id)}
                          className="h-4 w-4 accent-orange-500"
                        />
                        <span className="truncate">{c.nombre}</span>
                      </label>
                      <div className="flex shrink-0 items-center gap-1">
                        <Input
                          type="number"
                          step="0.01"
                          disabled={!c.activa}
                          className="!w-20 !py-1 text-right text-xs disabled:opacity-40"
                          value={c.tasaPct}
                          onChange={(e) => cambiarTasaCobertura(c.id, leerNum(e.target.value))}
                        />
                        <span className="text-xs text-muted-foreground">%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 4. OCT */}
          {res.incluyeOct && (
            <div className="glass min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-naranja-300" />
                  <h2 className="text-base font-semibold">{res.incluyeDecenal ? "4." : "3."} Control Técnico (OCT)</h2>
                </div>
                <Badge tone="info">Base {eur(res.oct.baseImponible)} + IVA</Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Misión E · Estabilidad principal (€ sin IVA)">
                  <Input
                    type="number"
                    step="10"
                    value={entrada.octMisionE}
                    onChange={(e) => setEntrada((p) => ({ ...p, octMisionE: leerNum(e.target.value) }))}
                  />
                </Field>
                <Field
                  label="Recargo obra empezada Q (€)"
                  hint={entrada.obra.tipoControl === "sin_control_inicio" ? "Aplicado al total OCT" : "Solo si obra sin control inicial"}
                >
                  <Input
                    type="number"
                    step="10"
                    disabled={entrada.obra.tipoControl !== "sin_control_inicio"}
                    value={entrada.octRecargoSinInicio}
                    onChange={(e) => setEntrada((p) => ({ ...p, octRecargoSinInicio: leerNum(e.target.value) }))}
                  />
                </Field>
                <Field label="IVA OCT (%)">
                  <Input
                    type="number"
                    step="1"
                    value={entrada.octIvaPct}
                    onChange={(e) => setEntrada((p) => ({ ...p, octIvaPct: leerNum(e.target.value) }))}
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Misiones adicionales OCT (marca las solicitadas)</div>
                <div className="space-y-1.5">
                  {entrada.misionesOct.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-xs sm:items-center">
                        <input
                          type="checkbox"
                          checked={m.activa}
                          onChange={() => toggleMision(m.id)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500 sm:mt-0"
                        />
                        <span className="min-w-0 break-words">
                          <span className="font-semibold text-naranja-300">{m.codigo}</span>{" "}
                          <span>{m.nombre}</span>
                        </span>
                      </label>
                      <div className="flex shrink-0 items-center justify-end gap-2">
                        {m.unidad !== "fijo" && (
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              min={1}
                              disabled={!m.activa}
                              className="!w-14 !px-2 !py-1 text-right text-xs disabled:opacity-40"
                              value={m.cantidad}
                              onChange={(e) => cambiarMision(m.id, "cantidad", Math.max(1, leerNum(e.target.value)))}
                            />
                            <span className="text-[11px] text-muted-foreground">{m.unidad}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            step="10"
                            disabled={!m.activa}
                            className="!w-20 !px-2 !py-1 text-right text-xs disabled:opacity-40"
                            value={m.precioUnitario}
                            onChange={(e) => cambiarMision(m.id, "precioUnitario", leerNum(e.target.value))}
                          />
                          <span className="text-[11px] text-muted-foreground">€</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Notas */}
          <div className="glass min-w-0 overflow-hidden p-4 sm:p-5">
            <Field label="Observaciones / notas adicionales (aparecerán en el PDF y en Facturación)">
              <Textarea
                rows={2}
                placeholder="Condiciones particulares, observaciones del proyecto..."
                value={entrada.notas}
                onChange={(e) => setEntrada((p) => ({ ...p, notas: e.target.value }))}
              />
            </Field>
          </div>
        </div>

        {/* COLUMNA DERECHA: RESUMEN EN VIVO (sin HazLaser para evitar parpadeo en Chromium) */}
        <div className="min-w-0 space-y-4">
          <div className="glass min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Resumen económico</h2>
              <Badge tone="ok">En tiempo real</Badge>
            </div>

            {res.incluyeDecenal && (
              <div className="space-y-1.5 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-naranja-300">
                  <span>Seguro Decenal ({res.decenal.tasaTotalPct.toFixed(2)}%)</span>
                  <span>{eur(res.decenal.totalConNotaria)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Prima neta {res.decenal.aplicaPrimaMinima ? "(mínima)" : ""}</span>
                  <span>{eur(res.decenal.primaNeta)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Impuestos ({entrada.impuestosPct}%)</span>
                  <span>{eur(res.decenal.impuestos)}</span>
                </div>
                {res.decenal.gastosTecnicos > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Gastos técnicos</span>
                    <span>{eur(res.decenal.gastosTecnicos)}</span>
                  </div>
                )}
                <div className="flex justify-between font-medium">
                  <span>Prima total</span>
                  <span>{eur(res.decenal.primaTotal)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Gastos notariales</span>
                  <span>{eur(res.decenal.gastosNotariales)}</span>
                </div>

                <div className="mt-2 border-t border-white/10 pt-2 text-[11px]">
                  {res.decenal.pagoFraccionado ? (
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">1er pago ({res.decenal.primerPago.pct}%)</span>
                        <span className="font-semibold">{eur(res.decenal.primerPago.primaTotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">2º pago ({res.decenal.segundoPago.pct}%) + notaría</span>
                        <span className="font-semibold">
                          {eur(res.decenal.segundoPago.primaTotal)} + {eur(res.decenal.gastosNotariales)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Pago único (sin OCT inicio)</span>
                      <span className="font-semibold">{eur(res.decenal.totalConNotaria)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {res.incluyeOct && (
              <div className="space-y-1.5 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-naranja-300">
                  <span>Control Técnico (OCT)</span>
                  <span>{eur(res.oct.totalConIva)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Misión E (Estabilidad)</span>
                  <span>{eur(res.oct.misionE)}</span>
                </div>
                {res.oct.recargoSinInicio > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Recargo obra empezada (Q)</span>
                    <span>{eur(res.oct.recargoSinInicio)}</span>
                  </div>
                )}
                {res.oct.totalExtras > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Misiones adicionales ({res.oct.misionesExtras.filter((m) => m.subtotal > 0).length})</span>
                    <span>{eur(res.oct.totalExtras)}</span>
                  </div>
                )}
                <div className="flex justify-between font-medium">
                  <span>Base imponible</span>
                  <span>{eur(res.oct.baseImponible)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>IVA ({res.oct.ivaPct}%)</span>
                  <span>{eur(res.oct.cuotaIva)}</span>
                </div>

                <div className="mt-2 space-y-1 border-t border-white/10 pt-2 text-[11px]">
                  {res.oct.hitosPago.map((h) => (
                    <div key={h.numero} className="flex justify-between gap-2">
                      <span className="truncate text-muted-foreground">Pago {h.numero}</span>
                      <span className="shrink-0 font-semibold">{eur(h.base)} + IVA</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-orange-400/35 bg-orange-500/15 p-3.5">
              <div className="text-[11px] uppercase tracking-wide text-orange-200">Total operación estimada</div>
              <div className="mt-0.5 font-display text-2xl font-bold text-white">{eur(res.totalOperacion)}</div>
              <div className="mt-1 text-[11px] text-orange-100/80">
                Franquicia Decenal: {res.decenal.franquiciaPct}% (máx. {eur(res.decenal.franquiciaMax)})
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <Button
                variant="primary"
                className="w-full justify-center"
                loading={generandoPdf}
                icon={<Download className="h-4 w-4" />}
                onClick={descargarPdf}
              >
                Descargar propuesta PDF
              </Button>
              <SoloEscritura>
                <Button
                  className="w-full justify-center"
                  loading={guardandoDoc}
                  icon={<FileCheck2 className="h-4 w-4" />}
                  onClick={guardarEnFacturacion}
                >
                  Guardar en Facturación / Firma
                </Button>
              </SoloEscritura>
            </div>
          </div>
        </div>
      </div>

      <ModalTarifas
        open={modalTarifas}
        onClose={() => setModalTarifas(false)}
        config={tarifas}
        onGuardar={actualizarTarifas}
        onRestaurar={() => {
          const t = restaurarTarifas(empresa.id);
          actualizarTarifas(t);
          toast.ok("Tarifas restauradas a valores de fábrica");
        }}
      />
    </div>
  );
}
