"use client";
import * as React from "react";
import { FileDown } from "lucide-react";
import { Button } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg } from "@/features/panel/comun";
import { descargarBlob } from "@/lib/export/descarga";
import { BUCKET, listar, listarPasos } from "@/lib/piscinas/servicio";
import type { Averia, Equipo, Foto, Obra, Parte } from "@/lib/piscinas/tipos";
import { nombreArchivoSeguro } from "@/lib/utils";

const MAX_FOTOS = 8;

const aDataUrl = (b: Blob) =>
  new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(new Error("No se pudo leer una foto"));
    r.readAsDataURL(b);
  });

export function Exportar({ obra }: { obra: Obra }) {
  const sb = useSupabase();
  const toast = useToast();
  const [ocupado, setOcupado] = React.useState(false);

  async function exportar() {
    setOcupado(true);
    try {
      const [equipos, pasos, partes, averias, filas] = await Promise.all([
        listar<Equipo>(sb, "piscina_equipos", obra.id, "created_at"),
        listarPasos(sb, obra.id),
        listar<Parte>(sb, "piscina_partes", obra.id, "fecha"),
        listar<Averia>(sb, "piscina_averias", obra.id, "fecha"),
        listar<Foto>(sb, "piscina_fotos", obra.id, "created_at"),
      ]);
      const fotos: string[] = [];
      for (const f of filas.slice(0, MAX_FOTOS)) {
        const { data } = await sb.storage.from(BUCKET).download(f.ruta);
        if (data) fotos.push(await aDataUrl(data));
      }
      const { generarPdfObra } = await import("./pdf-obra");
      descargarBlob(await generarPdfObra({ obra, equipos, pasos, partes, averias, fotos }), `Obra_${nombreArchivoSeguro(obra.nombre)}.pdf`);
      if (filas.length > fotos.length) toast.ok(`PDF con ${fotos.length} de ${filas.length} fotos`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setOcupado(false);
    }
  }

  return <Button className="!py-3" loading={ocupado} icon={<FileDown className="h-4 w-4" />} onClick={exportar}>Exportar ficha en PDF</Button>;
}
