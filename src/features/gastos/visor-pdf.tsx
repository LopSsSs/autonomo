"use client";
import * as React from "react";
import { ExternalLink } from "lucide-react";
import { ErrorBox, Modal, Spinner } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { mensajeError } from "@/lib/offline/queue";
import { urlFirmadaPdf } from "./guardar";

/** Muestra el PDF de un gasto (bucket privado `tickets`) con una URL firmada de 5 minutos. */
export function VisorPdf({ path, onClose }: { path: string | null; onClose: () => void }) {
  const sb = useSupabase();
  const [url, setUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setUrl(null);
    setError(null);
    if (!path) return;
    let vivo = true;
    urlFirmadaPdf(sb, path)
      .then((u) => vivo && setUrl(u))
      .catch((e) => vivo && setError(mensajeError(e)));
    return () => {
      vivo = false;
    };
  }, [sb, path]);

  return (
    <Modal open={!!path} onClose={onClose} title="Documento del gasto" size="xl">
      {error ? (
        <ErrorBox message={error} />
      ) : !url ? (
        <div className="grid place-items-center py-16">
          <Spinner className="h-7 w-7" />
        </div>
      ) : (
        <>
          <iframe src={url} title="PDF del gasto" className="h-[68dvh] w-full rounded-2xl bg-white" />
          <a className="glass-btn mt-3 inline-flex" href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" />
            Abrir en otra pestaña
          </a>
        </>
      )}
    </Modal>
  );
}
