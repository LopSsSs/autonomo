"use client";
import { Recurrencia } from "@/features/recurrencias/recurrencia";
import * as React from "react";
import { ErrorBox, Modal, Spinner } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { mensajeError } from "@/lib/offline/queue";
import type { BorradorGasto } from "@/lib/scanner/tipos";
import { RevisionGasto } from "./revision-gasto";
import { borradorDesdeFila, type FilaBienDb, type FilaGastoDb } from "./reglas";
import { VisorPdf } from "./visor-pdf";

interface Cargado {
  borrador: BorradorGasto;
  bienId: string | null;
  archivoPath: string | null;
}

/** Carga un gasto guardado (con su desglose de IVA y su bien de inversión) y lo abre en la pantalla de revisión. */
export function EditarGasto({ gastoId, onClose, onCambio }: { gastoId: string; onClose: () => void; onCambio: () => void }) {
  const sb = useSupabase();
  const [datos, setDatos] = React.useState<Cargado | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [verPdf, setVerPdf] = React.useState<string | null>(null);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      const [g, iva, bien] = await Promise.all([
        sb.from("gastos").select("*").eq("id", gastoId).single(),
        sb.from("gastos_iva").select("iva_pct,base,cuota").eq("gasto_id", gastoId),
        sb.from("bienes_inversion").select("id,descripcion,vida_util_anios,coef_amortizacion_pct,valor_residual").eq("gasto_id", gastoId).maybeSingle(),
      ]);
      if (g.error) throw g.error;
      if (iva.error) throw iva.error;
      const fila = g.data as FilaGastoDb;
      const fb = (bien.data as FilaBienDb | null) ?? null;
      if (vivo) setDatos({ borrador: borradorDesdeFila(fila, iva.data ?? [], fb), bienId: fb?.id ?? null, archivoPath: fila.archivo_path });
    })().catch((e) => vivo && setError(mensajeError(e)));
    return () => {
      vivo = false;
    };
  }, [sb, gastoId]);

  if (error || !datos) {
    return (
      <Modal open onClose={onClose} title="Detalle del gasto">
        {error ? <ErrorBox message={error} /> : <div className="grid place-items-center py-16"><Spinner className="h-7 w-7" /></div>}
      </Modal>
    );
  }
  return (
    <>
      <RevisionGasto
        gastoId={gastoId}
        bienId={datos.bienId}
        borradorInicial={datos.borrador}
        archivoPath={datos.archivoPath}
        onVerPdf={setVerPdf}
        onClose={onClose}
        onGuardado={onCambio}
        onEliminado={onCambio}
        extra={<div className="border-t border-white/10 pt-3"><Recurrencia tipo="gasto" id={gastoId} fechaBase={datos.borrador.fecha || null} /></div>}
      />
      <VisorPdf path={verPdf} onClose={() => setVerPdf(null)} />
    </>
  );
}
