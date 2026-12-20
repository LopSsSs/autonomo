"use client";
import * as React from "react";
import { Send } from "lucide-react";
import { Button, ErrorBox, PageHeader, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import type { PlantillaCampana } from "@/lib/campanas/tipos";
import {
  cargarContadores,
  cargarPlantillas,
  type ContadoresTabs,
} from "./datos";
import { ModalImportarContactos, type ResultadoImportarModal } from "./modal-importar-contactos";
import { ModalNuevaCampana, type ResultadoNuevaCampana } from "./modal-nueva-campana";
import { TabAjustes } from "./tab-ajustes";
import { TabCampana } from "./tab-campana";
import { TabContactos } from "./tab-contactos";
import { TabRespuestas } from "./tab-respuestas";

type Vista = "campana" | "cerradas" | "contactos" | "respuestas" | "ajustes";

const CONTADORES_INICIALES: ContadoresTabs = {
  contactos: 0,
  bajas: 0,
  respuestasTotal: 0,
  respuestasPorContestar: 0,
  campanasCerradas: 0,
};

/** Vista principal de la pestaña «Campañas» (captación por correo uno a uno, gestionada por el trabajador). */
export function CampanasView() {
  const sb = useSupabase();
  const { empresa } = useEmpresa();

  const [vista, setVista] = React.useState<Vista>("campana");
  const [campanaId, setCampanaId] = React.useState<string | null>(null);
  const [campanaCerradaId, setCampanaCerradaId] = React.useState<string | null>(null);
  const [plantillas, setPlantillas] = React.useState<PlantillaCampana[]>([]);
  const [contadores, setContadores] = React.useState<ContadoresTabs>(CONTADORES_INICIALES);
  const [claveRefresco, setClaveRefresco] = React.useState(0);

  const [abrirNueva, setAbrirNueva] = React.useState(false);
  const [abrirImportar, setAbrirImportar] = React.useState(false);
  const [avisoGlobal, setAvisoGlobal] = React.useState<string | null>(null);
  const [errorGlobal, setErrorGlobal] = React.useState<string | null>(null);

  const refrescarPlantillas = React.useCallback(async () => {
    try {
      const lista = await cargarPlantillas(sb, empresa.id);
      setPlantillas(lista);
      setErrorGlobal(null);
    } catch (e: unknown) {
      setErrorGlobal(errMsg(e));
    }
  }, [sb, empresa.id]);

  const refrescarContadores = React.useCallback(async () => {
    try {
      const c = await cargarContadores(sb, empresa.id);
      setContadores(c);
      setErrorGlobal(null);
    } catch (e: unknown) {
      setErrorGlobal(errMsg(e));
    }
  }, [sb, empresa.id]);

  React.useEffect(() => {
    void Promise.all([refrescarPlantillas(), refrescarContadores()]);
  }, [refrescarPlantillas, refrescarContadores]);

  const alCrearCampana = (res: ResultadoNuevaCampana) => {
    setCampanaId(res.campanaId);
    setVista("campana");
    setClaveRefresco((n) => n + 1);
    const detalleSaltados =
      res.saltados > 0
        ? ` (${res.saltados} ${res.saltados === 1 ? "contacto saltado" : "contactos saltados"} al renderizar)`
        : "";
    const detalleIa = res.limpiadosConIa ? " · nombres limpiados con IA" : "";
    setAvisoGlobal(
      `Campaña «${res.nombre}» lista para empezar con ${res.insertados} envíos en cola${detalleIa}${detalleSaltados}. Pulsa «Iniciar» para enviar los 10 primeros.`,
    );
    void refrescarContadores();
  };

  const alCerrarCampana = (nombreCampana: string) => {
    setCampanaId(null);
    setClaveRefresco((n) => n + 1);
    setAvisoGlobal(`Campaña «${nombreCampana}» cerrada y guardada en «Campañas cerradas».`);
    void refrescarContadores();
  };

  const alRestaurarCampana = (idRestaurada: string, nombreCampana: string) => {
    setCampanaCerradaId(null);
    setCampanaId(idRestaurada);
    setVista("campana");
    setClaveRefresco((n) => n + 1);
    setAvisoGlobal(`Campaña «${nombreCampana}» restaurada en «Campaña activa».`);
    void refrescarContadores();
  };

  const alImportarContactos = (res: ResultadoImportarModal) => {
    setVista("contactos");
    setClaveRefresco((n) => n + 1);
    const partes = [`${res.procesados} procesados`];
    if (res.bajas > 0) partes.push(`${res.bajas} bajas excluidas`);
    if (res.yaEnviados > 0) partes.push(`${res.yaEnviados} ya enviados`);
    if (res.duplicados > 0) partes.push(`${res.duplicados} duplicados`);
    if (res.invalidos > 0) partes.push(`${res.invalidos} no válidos`);
    if (res.limpiarIa) partes.push("limpieza IA solicitada");
    setAvisoGlobal(`Importación de «${res.archivo}» completada: ${partes.join(" · ")}.`);
    void refrescarContadores();
  };

  return (
    <div>
      <PageHeader
        title="Campañas"
        subtitle="Captación de clientes por correo · uno a uno, a ritmo humano"
        actions={
          <SoloEscritura>
            <Button variant="primary" icon={<Send className="h-4 w-4" />} onClick={() => setAbrirNueva(true)}>
              Nueva campaña
            </Button>
          </SoloEscritura>
        }
      />

      {errorGlobal && (
        <div role="alert" className="mb-4">
          <ErrorBox message={errorGlobal} />
        </div>
      )}

      {avisoGlobal && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
          <span>{avisoGlobal}</span>
          <Button variant="ghost" className="!px-2 !py-1 !text-xs" onClick={() => setAvisoGlobal(null)}>
            Ocultar
          </Button>
        </div>
      )}

      <div className="mb-4">
        <Tabs<Vista>
          value={vista}
          onChange={setVista}
          items={[
            { id: "campana", label: "Campaña activa" },
            { id: "cerradas", label: "Campañas cerradas", count: contadores.campanasCerradas },
            { id: "contactos", label: "Contactos", count: contadores.contactos },
            { id: "respuestas", label: "Respuestas", count: contadores.respuestasPorContestar },
            { id: "ajustes", label: "Ajustes" },
          ]}
        />
      </div>

      {vista === "campana" && (
        <TabCampana
          key="activas"
          modoVista="activas"
          campanaId={campanaId}
          onSeleccionarCampana={setCampanaId}
          plantillas={plantillas}
          contadores={contadores}
          claveRefresco={claveRefresco}
          onRefrescarContadores={refrescarContadores}
          onAbrirNueva={() => setAbrirNueva(true)}
          onCampanaCerrada={alCerrarCampana}
          onCampanaRestaurada={alRestaurarCampana}
        />
      )}

      {vista === "cerradas" && (
        <TabCampana
          key="cerradas"
          modoVista="cerradas"
          campanaId={campanaCerradaId}
          onSeleccionarCampana={setCampanaCerradaId}
          plantillas={plantillas}
          contadores={contadores}
          claveRefresco={claveRefresco}
          onRefrescarContadores={refrescarContadores}
          onAbrirNueva={() => setAbrirNueva(true)}
          onCampanaCerrada={alCerrarCampana}
          onCampanaRestaurada={alRestaurarCampana}
        />
      )}

      {vista === "contactos" && (
        <TabContactos
          plantillas={plantillas}
          claveRefresco={claveRefresco}
          onAbrirImportar={() => setAbrirImportar(true)}
          onRefrescarContadores={refrescarContadores}
        />
      )}

      {vista === "respuestas" && (
        <TabRespuestas
          claveRefresco={claveRefresco}
          onRefrescarContadores={refrescarContadores}
        />
      )}

      {vista === "ajustes" && (
        <TabAjustes
          plantillas={plantillas}
          claveRefresco={claveRefresco}
          onRefrescarPlantillas={refrescarPlantillas}
          onRefrescarContadores={refrescarContadores}
        />
      )}

      <ModalNuevaCampana
        abierto={abrirNueva}
        onCerrar={() => setAbrirNueva(false)}
        plantillas={plantillas}
        onCreada={alCrearCampana}
      />

      <ModalImportarContactos
        abierto={abrirImportar}
        onCerrar={() => setAbrirImportar(false)}
        onImportado={alImportarContactos}
      />
    </div>
  );
}
