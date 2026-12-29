"use client";
/** Piezas compartidas de la pestaña «Piscinas». */
import * as React from "react";
import { Trash2 } from "lucide-react";
import { Button, ErrorBox, Spinner } from "@/components/glass";
import { errMsg } from "@/features/panel/comun";

/** Carga datos y permite recargarlos tras un cambio. */
export function useCarga<T>(cargar: () => Promise<T>, deps: React.DependencyList) {
  const [datos, setDatos] = React.useState<T | undefined>(undefined);
  const [error, setError] = React.useState<string | null>(null);
  const [version, setVersion] = React.useState(0);
  const recargar = React.useCallback(() => setVersion((v) => v + 1), []);
  const ref = React.useRef(cargar);
  ref.current = cargar;
  React.useEffect(() => {
    let vivo = true;
    ref.current()
      .then((d) => { if (vivo) { setDatos(d); setError(null); } })
      .catch((e) => { if (vivo) setError(errMsg(e)); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);
  return { datos, error, recargar };
}

export function Cargando({ error }: { error: string | null }) {
  return error ? <ErrorBox message={error} /> : <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>;
}

/** Borrado en dos toques: evita perder datos con el dedo en obra. */
export function BotonBorrar({ onBorrar, texto = "Borrar" }: { onBorrar: () => Promise<void> | void; texto?: string }) {
  const [confirmar, setConfirmar] = React.useState(false);
  const [ocupado, setOcupado] = React.useState(false);
  React.useEffect(() => {
    if (!confirmar) return;
    const t = setTimeout(() => setConfirmar(false), 5000);
    return () => clearTimeout(t);
  }, [confirmar]);
  return (
    <Button
      variant={confirmar ? "danger" : "ghost"}
      loading={ocupado}
      icon={<Trash2 className="h-4 w-4" />}
      onClick={async () => {
        if (!confirmar) return setConfirmar(true);
        setOcupado(true);
        await onBorrar();
        setOcupado(false);
        setConfirmar(false);
      }}
    >
      {confirmar ? "¿Seguro?" : texto}
    </Button>
  );
}
