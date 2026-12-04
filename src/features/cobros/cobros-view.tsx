"use client";
import * as React from "react";
import { PageHeader, Tabs } from "@/components/glass";
import dynamic from "next/dynamic";
// La pestaña «Banco y conciliación» se descarga al abrirla.
const Conciliacion = dynamic(() => import("./conciliacion").then((m) => m.Conciliacion), { ssr: false });
const ImportarExtracto = dynamic(() => import("./importar-extracto").then((m) => m.ImportarExtracto), { ssr: false });
const MovimientosBanco = dynamic(() => import("./movimientos-banco").then((m) => m.MovimientosBanco), { ssr: false });
import { Pendientes } from "./pendientes";

type Vista = "pendientes" | "banco";

/** Cobros: facturas pendientes/vencidas, extractos bancarios y conciliación. */
export function CobrosView() {
  const [vista, setVista] = React.useState<Vista>("pendientes");
  // Se incrementa cuando algo cambia (cobro, importación, conciliación) para que las secciones se recarguen.
  const [version, setVersion] = React.useState(0);
  const cambio = React.useCallback(() => setVersion((v) => v + 1), []);

  return (
    <div>
      <PageHeader title="Cobros" subtitle="Facturas pendientes, extractos bancarios y conciliación" />
      <div className="mb-4">
        <Tabs<Vista>
          value={vista}
          onChange={setVista}
          items={[
            { id: "pendientes", label: "Pendientes de cobro" },
            { id: "banco", label: "Banco y conciliación" },
          ]}
        />
      </div>
      {vista === "pendientes" ? (
        <Pendientes version={version} onCambio={cambio} />
      ) : (
        <div className="grid gap-4">
          <ImportarExtracto onImportado={cambio} />
          <Conciliacion version={version} onCambio={cambio} />
          <MovimientosBanco version={version} onCambio={cambio} />
        </div>
      )}
    </div>
  );
}
