"use client";
import * as React from "react";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import {
  colaDisponible, contarCola, EVENTO_COLA, mensajeError, sincronizarCola,
} from "@/lib/offline/queue";
import { guardarGasto } from "./guardar";

/**
 * Estado de la cola offline de gastos y sincronización automática:
 * al montar, al volver la conexión (evento `online`) y bajo demanda (`sincronizar()`).
 * `alSincronizar` se llama cuando se han subido gastos (para recargar el listado).
 */
export function useColaOffline(empresaId: string, alSincronizar?: () => void) {
  const sb = useSupabase();
  const toast = useToast();
  const [pendientes, setPendientes] = React.useState(0);
  const [sincronizando, setSincronizando] = React.useState(false);
  const alRef = React.useRef(alSincronizar);
  alRef.current = alSincronizar;

  const refrescar = React.useCallback(async () => {
    try {
      setPendientes(colaDisponible() ? await contarCola(empresaId) : 0);
    } catch {
      setPendientes(0);
    }
  }, [empresaId]);

  const sincronizar = React.useCallback(
    async (manual = false) => {
      if (!colaDisponible()) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (manual) toast.error("Sin conexión: los gastos se sincronizarán al volver la red.");
        return;
      }
      setSincronizando(true);
      try {
        const r = await sincronizarCola(empresaId, (it) =>
          guardarGasto(sb, { id: it.id, empresaId: it.empresaId, borrador: it.borrador, pdf: it.pdf, paginas: it.paginas, ocr: it.ocr }),
        );
        if (r.sincronizados) {
          toast.ok(r.sincronizados === 1 ? "1 gasto sincronizado" : `${r.sincronizados} gastos sincronizados`);
          alRef.current?.();
        }
        if (r.rechazados) {
          toast.error(`${r.rechazados === 1 ? "1 gasto rechazado" : `${r.rechazados} gastos rechazados`}: ${r.errores[0] ?? "revisa los datos"}`);
        } else if (manual && r.sinRed) {
          toast.error("No se pudo conectar con el servidor. Inténtalo de nuevo.");
        } else if (manual && !r.sincronizados) {
          toast.ok("No hay gastos pendientes de sincronizar.");
        }
      } catch (e) {
        if (manual) toast.error(mensajeError(e));
      } finally {
        setSincronizando(false);
        await refrescar();
      }
    },
    [empresaId, refrescar, sb, toast],
  );

  React.useEffect(() => {
    void refrescar();
    void sincronizar(false);
  }, [refrescar, sincronizar]);

  React.useEffect(() => {
    const alVolverRed = () => void sincronizar(false);
    const alCambiarCola = () => void refrescar();
    window.addEventListener("online", alVolverRed);
    window.addEventListener(EVENTO_COLA, alCambiarCola);
    return () => {
      window.removeEventListener("online", alVolverRed);
      window.removeEventListener(EVENTO_COLA, alCambiarCola);
    };
  }, [refrescar, sincronizar]);

  return { pendientes, sincronizando, sincronizar: () => sincronizar(true), refrescar };
}
