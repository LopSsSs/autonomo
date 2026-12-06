"use client";
import * as React from "react";
import { Aviso } from "./comun";
import { ErrorBox, Field, PageHeader, Select, Spinner, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { proximosPlazos, type ModeloId, type Trimestre } from "@/lib/fiscal";
import { numForm } from "@/features/panel/comun";
import { calcularFiscal, type DatosFiscales, type PerfilCalculo } from "./calculos";
import { cargarDatosFiscales, mensajeError } from "./datos";
import { useVista } from "@/lib/use-vista";
import { TabResumen, type IdPestana } from "./tab-resumen";
import dynamic from "next/dynamic";
import type { Alcance } from "./tab-libros";
// Las pestañas se descargan al abrirlas; la de resumen va en el primer paquete.
const Tab100 = dynamic(() => import("./tab-modelos").then((m) => m.Tab100), { ssr: false });
const Tab130 = dynamic(() => import("./tab-modelos").then((m) => m.Tab130), { ssr: false });
const Tab303 = dynamic(() => import("./tab-modelos").then((m) => m.Tab303), { ssr: false });
const Tab347 = dynamic(() => import("./tab-modelos").then((m) => m.Tab347), { ssr: false });
const Tab390 = dynamic(() => import("./tab-modelos").then((m) => m.Tab390), { ssr: false });
const TabRetenciones = dynamic(() => import("./tab-modelos").then((m) => m.TabRetenciones), { ssr: false });
const TabBienes = dynamic(() => import("./tab-libros").then((m) => m.TabBienes), { ssr: false });
const TabLibros = dynamic(() => import("./tab-libros").then((m) => m.TabLibros), { ssr: false });

const ANIOS_ATRAS = 5;

export default function FiscalView() {
  const sb = useSupabase();
  const { empresa, perfil } = useEmpresa();
  const autonomo = empresa.regimen === "autonomo";

  // La fecha se fija en el cliente para no desincronizar la hidratación.
  const [hoy, setHoy] = React.useState<Date | null>(null);
  const [anio, setAnio] = React.useState<number | null>(null);
  const [trimestre, setTrimestre] = React.useState<Trimestre>(1);
  const [pestana, setPestana] = React.useState<IdPestana>("resumen");
  const [alcance, setAlcance] = React.useState<Alcance>("trimestre");
  const [pagosManual, setPagosManual] = React.useState("");
  React.useEffect(() => {
    const d = new Date();
    setHoy(d);
    setAnio(d.getFullYear());
    setTrimestre((Math.floor(d.getMonth() / 3) + 1) as Trimestre);
  }, []);

  // Caché SWR por empresa + año: volver a /fiscal (o a un año ya visto) pinta al instante y revalida detrás.
  const anioClave = anio ?? new Date().getFullYear();
  const vista = useVista<DatosFiscales>("fiscal", { anio: anioClave }, async () => {
    try {
      return await cargarDatosFiscales(sb, empresa.id, anioClave);
    } catch (e) {
      throw new Error(mensajeError(e));
    }
  }, anio !== null);
  const datos = vista.datos ?? null;
  const error = vista.error;

  // Cambiar de periodo descarta el ajuste manual de pagos previos (era de otro trimestre).
  React.useEffect(() => setPagosManual(""), [anio, trimestre]);

  const perfilCalculo = React.useMemo<PerfilCalculo>(
    () => ({
      autonomo,
      directaSimplificada: (perfil?.estimacion_irpf ?? "directa_simplificada") === "directa_simplificada",
      dificilJustificacion: perfil?.gastos_dificil_justificacion ?? true,
      cuotaMensualReta: Number(perfil?.cuota_mensual_reta ?? 0) || 0,
      fechaAltaActividad: perfil?.fecha_alta_actividad ?? null,
    }),
    [autonomo, perfil],
  );

  const manual = numForm(pagosManual);
  const resultado = React.useMemo(
    () => (datos && anio !== null ? calcularFiscal(datos, perfilCalculo, anio, trimestre, { pagosPrevios130: manual }) : null),
    [datos, perfilCalculo, anio, trimestre, manual],
  );

  const esAnioActual = hoy !== null && anio === hoy.getFullYear();
  const plazos = React.useMemo(() => {
    if (!hoy) return [];
    const modelos: ModeloId[] | undefined = autonomo ? undefined : ["303", "111", "115", "390", "347"];
    return proximosPlazos(hoy, { horizonteDias: 150, modelos, exento130: esAnioActual && resultado?.regla70.anterior.exento === true });
  }, [hoy, autonomo, esAnioActual, resultado]);

  // Si el perfil no es de autónomo y la pestaña activa ya no existe, vuelve al resumen.
  const items = React.useMemo(() => {
    const todas: { id: IdPestana; label: string; solo?: "autonomo" }[] = [
      { id: "resumen", label: "Resumen" },
      { id: "303", label: "303" },
      { id: "130", label: "130", solo: "autonomo" },
      { id: "ret", label: "111/115" },
      { id: "390", label: "390" },
      { id: "347", label: "347" },
      { id: "100", label: "100", solo: "autonomo" },
      { id: "libros", label: "Libros" },
      { id: "bienes", label: "Bienes" },
    ];
    return todas.filter((t) => !t.solo || autonomo);
  }, [autonomo]);
  React.useEffect(() => {
    if (!items.some((i) => i.id === pestana)) setPestana("resumen");
  }, [items, pestana]);

  const cabecera = (
    <PageHeader
      title="Fiscal"
      subtitle="Modelos trimestrales y anuales, libros registro y paquete para tu gestoría"
      actions={
        anio !== null && hoy ? (
          <div className="flex items-end gap-2">
            <Field label="Año" className="w-28">
              <Select value={anio} onChange={(e) => setAnio(Number(e.target.value))} aria-label="Año fiscal">
                {Array.from({ length: ANIOS_ATRAS + 1 }, (_, i) => hoy.getFullYear() - i).map((y) => <option key={y} value={y}>{y}</option>)}
              </Select>
            </Field>
            <Field label="Trimestre" className="w-32">
              <Select value={trimestre} onChange={(e) => setTrimestre(Number(e.target.value) as Trimestre)} aria-label="Trimestre">
                {[1, 2, 3, 4].map((t) => <option key={t} value={t}>{t}T</option>)}
              </Select>
            </Field>
          </div>
        ) : undefined
      }
    />
  );

  if (anio === null || (!datos && !error)) {
    return (
      <div>
        {cabecera}
        <div className="grid place-items-center py-16"><Spinner className="h-7 w-7" /></div>
      </div>
    );
  }
  if (error || !datos || !resultado) {
    return (
      <div>
        {cabecera}
        <ErrorBox message={error ?? "No se pudieron cargar los datos fiscales."} />
      </div>
    );
  }

  const comunes = { sb, empresaId: empresa.id, empresaNombre: empresa.nombre_comercial ?? empresa.razon_social, datos, anio, trimestre, alcance };

  return (
    <div className="space-y-4">
      {cabecera}
      <Tabs<IdPestana> value={pestana} onChange={setPestana} items={items} />
      <Aviso>Borradores de cálculo con los datos de la app (facturas emitidas y gastos validados). Revísalos con tu gestoría antes de presentar en la Sede Electrónica de la AEAT.</Aviso>

      {pestana === "resumen" && <TabResumen r={resultado} plazos={plazos} autonomo={autonomo} plazosAplicables={esAnioActual} onIr={setPestana} />}
      {pestana === "303" && <Tab303 r={resultado} />}
      {pestana === "130" && <Tab130 r={resultado} pagosManual={pagosManual} onPagosManual={setPagosManual} />}
      {pestana === "ret" && <TabRetenciones r={resultado} />}
      {pestana === "390" && <Tab390 r={resultado} />}
      {pestana === "347" && <Tab347 m={resultado.modelo347} />}
      {pestana === "100" && <Tab100 r={resultado} />}
      {pestana === "libros" && <TabLibros {...comunes} onAlcance={setAlcance} />}
      {pestana === "bienes" && <TabBienes {...comunes} onAlcance={setAlcance} />}
    </div>
  );
}
