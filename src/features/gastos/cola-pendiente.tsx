"use client";
import * as React from "react";
import { CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { Badge, Button, EmptyState, Modal } from "@/components/glass";
import { useToast } from "@/components/providers/toast-provider";
import { EVENTO_COLA, listarCola, marcarParaReintento, mensajeError, quitarDeCola, type ItemCola } from "@/lib/offline/queue";
import { eur, fechaES } from "@/lib/utils";
import { totalesBorrador } from "./reglas";

/** Indicador «N pendientes» de la cola offline y lista para sincronizar, reintentar o descartar. */
export function ColaPendiente({
  empresaId, pendientes, sincronizando, onSincronizar,
}: { empresaId: string; pendientes: number; sincronizando: boolean; onSincronizar: () => void }) {
  const toast = useToast();
  const [abierto, setAbierto] = React.useState(false);
  const [items, setItems] = React.useState<ItemCola[]>([]);

  const cargar = React.useCallback(async () => {
    try {
      setItems(await listarCola(empresaId));
    } catch {
      setItems([]);
    }
  }, [empresaId]);

  React.useEffect(() => {
    if (!abierto) return;
    void cargar();
    window.addEventListener(EVENTO_COLA, cargar);
    return () => window.removeEventListener(EVENTO_COLA, cargar);
  }, [abierto, cargar]);

  if (pendientes === 0 && !abierto) return null;

  const accion = async (f: () => Promise<unknown>) => {
    try {
      await f();
    } catch (e) {
      toast.error(mensajeError(e));
    }
  };

  return (
    <>
      <Button
        variant="glass"
        onClick={() => setAbierto(true)}
        icon={sincronizando ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CloudOff className="h-4 w-4" />}
        aria-label={`${pendientes} gastos pendientes de sincronizar`}
      >
        {pendientes} {pendientes === 1 ? "pendiente" : "pendientes"}
      </Button>

      <Modal
        open={abierto}
        onClose={() => setAbierto(false)}
        title="Gastos pendientes de sincronizar"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAbierto(false)}>Cerrar</Button>
            <Button variant="primary" icon={<RefreshCw className="h-4 w-4" />} loading={sincronizando} onClick={onSincronizar} disabled={items.length === 0}>
              Sincronizar ahora
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">
          Estos gastos se guardaron en este dispositivo y se envían solos al volver la conexión. Los rechazados necesitan revisión.
        </p>
        {items.length === 0 ? (
          <EmptyState title="Todo sincronizado" text="No quedan gastos pendientes en este dispositivo." />
        ) : (
          <ul className="space-y-2">
            {items.map((it) => (
              <li key={it.id} className="glass-card !p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{it.borrador.proveedor_nombre || it.borrador.concepto || "Gasto sin proveedor"}</div>
                    <div className="text-xs text-muted-foreground">
                      {fechaES(it.borrador.fecha)} · {eur(totalesBorrador(it.borrador).total)} · {it.pdf ? "con PDF" : "sin PDF"}
                    </div>
                  </div>
                  <Badge tone={it.estado === "error" ? "bad" : "warn"}>{it.estado === "error" ? "Rechazado" : "Pendiente"}</Badge>
                </div>
                {it.ultimoError && <p className="mt-2 text-xs text-red-200">{it.ultimoError}</p>}
                <div className="mt-2 flex justify-end gap-2">
                  {it.estado === "error" && (
                    <Button variant="ghost" className="!py-1.5" onClick={() => accion(() => marcarParaReintento(it.id))}>
                      Reintentar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="!py-1.5"
                    icon={<Trash2 className="h-4 w-4" />}
                    onClick={() => {
                      if (window.confirm("¿Descartar este gasto? Se perderá el PDF guardado en el dispositivo.")) void accion(() => quitarDeCola(it.id));
                    }}
                  >
                    Descartar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
