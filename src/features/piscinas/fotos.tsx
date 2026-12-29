"use client";
/** Fotos de una obra o de un parte: subida (comprimida), vista previa y borrado. */
import * as React from "react";
import { Camera, ImagePlus } from "lucide-react";
import { Modal } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { borrarFoto, listar, registrarFoto, urlsFirmadas } from "@/lib/piscinas/servicio";
import type { Foto, Obra } from "@/lib/piscinas/tipos";
import { procesarImagen } from "@/lib/scanner/imagen";
import { BotonBorrar, Cargando, useCarga } from "./comun";

/** JPEG de 1600 px como máximo, sin retoques: pesa poco y cabe en los límites del servidor. */
export const comprimir = async (archivo: File) => (await procesarImagen(archivo, { mejorar: false })).blob;

/** Dos botones grandes: hacer foto con la cámara o elegirla de la galería. */
export function ElegirFoto({ onFotos, multiple = false, ocupado = false }: { onFotos: (f: File[]) => void; multiple?: boolean; ocupado?: boolean }) {
  const boton = (texto: string, icono: React.ReactNode, camara: boolean) => (
    <label className="glass-btn !justify-center !py-3 text-sm focus-within:ring-2 focus-within:ring-orange-400">
      {icono} {texto}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={ocupado}
        multiple={multiple && !camara}
        {...(camara ? { capture: "environment" as const } : {})}
        onChange={(e) => {
          const lista = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (lista.length) onFotos(lista);
        }}
      />
    </label>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      {boton("Hacer foto", <Camera className="h-4 w-4" />, true)}
      {boton("Galería", <ImagePlus className="h-4 w-4" />, false)}
    </div>
  );
}

export function Galeria({ obra, parteId = null }: { obra: Obra; parteId?: string | null }) {
  const sb = useSupabase();
  const toast = useToast();
  const puede = usePuedeEscribir();
  const [ocupado, setOcupado] = React.useState(false);
  const [vista, setVista] = React.useState<(Foto & { url: string }) | null>(null);
  const { datos, error, recargar } = useCarga(async () => {
    const todas = await listar<Foto>(sb, "piscina_fotos", obra.id, "created_at");
    const fotos = parteId ? todas.filter((f) => f.parte_id === parteId) : todas;
    const urls = await urlsFirmadas(sb, fotos.map((f) => f.ruta));
    return fotos.map((f) => ({ ...f, url: urls.get(f.ruta) ?? "" }));
  }, [sb, obra.id, parteId]);

  async function subir(archivos: File[]) {
    setOcupado(true);
    try {
      for (const a of archivos) await registrarFoto(sb, obra.empresa_id, obra.id, await comprimir(a), parteId);
      toast.ok("Fotos subidas");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setOcupado(false);
      recargar();
    }
  }

  if (!datos) return <Cargando error={error} />;
  return (
    <div className="grid gap-3">
      {puede && <ElegirFoto multiple ocupado={ocupado} onFotos={subir} />}
      {ocupado && <p className="text-sm text-muted-foreground" role="status">Subiendo…</p>}
      {datos.length === 0 ? <p className="text-sm text-muted-foreground">Sin fotos todavía.</p> : (
        <ul className="grid grid-cols-3 gap-2">
          {datos.map((f) => (
            <li key={f.id}>
              <button type="button" className="block w-full" aria-label="Ver foto" onClick={() => setVista(f)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal de Storage */}
                <img src={f.url} alt="Foto de la obra" loading="lazy" className="aspect-square w-full rounded-xl bg-white/5 object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={vista !== null} onClose={() => setVista(null)} title="Foto" size="lg">
        {vista && (
          <div className="grid gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal de Storage */}
            <img src={vista.url} alt="Foto de la obra" className="w-full rounded-xl" />
            {puede && (
              <BotonBorrar texto="Borrar foto" onBorrar={async () => {
                try {
                  await borrarFoto(sb, vista);
                  setVista(null);
                  recargar();
                } catch (e) {
                  toast.error(errMsg(e));
                }
              }} />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
