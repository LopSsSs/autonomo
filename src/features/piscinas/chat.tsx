"use client";
/** Asistente de piscinas: general o especialista en cuadros eléctricos, con historiales separados. */
import * as React from "react";
import { Send, X } from "lucide-react";
import { Button, Card, ErrorBox, IconButton, Tabs, Textarea } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { AVISO_CUADROS } from "@/lib/piscinas/prompts";
import { BUCKET, comprobar, subirImagen, urlsFirmadas } from "@/lib/piscinas/servicio";
import type { Ambito, Mensaje, Obra } from "@/lib/piscinas/tipos";
import { cn } from "@/lib/utils";
import { BotonBorrar, Cargando, useCarga } from "./comun";
import { comprimir, ElegirFoto } from "./fotos";

function Conversacion({ obra, ambito }: { obra?: Obra; ambito: Ambito }) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puede = usePuedeEscribir();
  const [pregunta, setPregunta] = React.useState("");
  const [foto, setFoto] = React.useState<File | null>(null);
  const [enviando, setEnviando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { datos, error: errorCarga, recargar } = useCarga(async () => {
    let q = sb.from("piscina_mensajes").select("*").eq("empresa_id", empresa.id).eq("ambito", ambito);
    q = obra ? q.eq("obra_id", obra.id) : q.is("obra_id", null);
    const r = comprobar(await q.order("created_at", { ascending: false }).limit(60));
    const mensajes = ((r.data ?? []) as Mensaje[]).reverse();
    const urls = await urlsFirmadas(sb, mensajes.flatMap((m) => (m.foto_ruta ? [m.foto_ruta] : [])));
    return { mensajes, urls };
  }, [sb, empresa.id, ambito, obra?.id]);

  async function enviar() {
    if (!pregunta.trim() && !foto) return setError("Escribe la pregunta");
    setEnviando(true);
    setError(null);
    let ruta: string | null = null;
    try {
      if (foto) ruta = await subirImagen(sb, `${empresa.id}/chat`, await comprimir(foto));
      const res = await fetch("/api/piscinas/asistente", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          empresaId: empresa.id, obraId: obra?.id ?? null, ambito, fotoRuta: ruta,
          pregunta: pregunta.trim() || (ambito === "cuadros"
            ? "Revisa este cuadro: qué se ve, posibles fallos y qué comprobar."
            : "Analiza esta foto de la piscina o instalación: qué se ve, metros cúbicos aproximados si se aprecia el vaso y qué tener en cuenta."),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "No se pudo responder");
      setPregunta("");
      setFoto(null);
      recargar();
    } catch (e) {
      if (ruta) await sb.storage.from(BUCKET).remove([ruta]);
      setError(errMsg(e));
    } finally {
      setEnviando(false);
    }
  }

  async function vaciar() {
    try {
      const fotos = (datos?.mensajes ?? []).flatMap((m) => (m.foto_ruta ? [m.foto_ruta] : []));
      if (fotos.length) await sb.storage.from(BUCKET).remove(fotos);
      let q = sb.from("piscina_mensajes").delete().eq("empresa_id", empresa.id).eq("ambito", ambito);
      q = obra ? q.eq("obra_id", obra.id) : q.is("obra_id", null);
      comprobar(await q);
      recargar();
    } catch (e) {
      setError(errMsg(e));
    }
  }

  if (!datos) return <Cargando error={errorCarga} />;
  return (
    <div className="grid gap-3">
      {ambito === "cuadros" && <p className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">{AVISO_CUADROS}</p>}
      {datos.mensajes.length === 0 && <p className="text-sm text-muted-foreground">{obra ? "Pregunta sobre esta obra: ya conozco sus medidas y equipos." : "Pregunta lo que necesites."}</p>}
      {datos.mensajes.map((m) => (
        <Card key={m.id} className={cn(m.rol === "usuario" && "ml-8")}>
          <div className="text-xs font-semibold text-muted-foreground">{m.rol === "usuario" ? "Tú" : "Asistente"}</div>
          {m.foto_ruta && datos.urls.get(m.foto_ruta) && (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal de Storage
            <img src={datos.urls.get(m.foto_ruta)} alt={ambito === "cuadros" ? "Foto del cuadro" : "Foto adjunta"} className="mt-2 max-h-64 rounded-xl" />
          )}
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.texto}</p>
        </Card>
      ))}
      {enviando && <p role="status" className="text-sm text-muted-foreground">Pensando…</p>}
      <ErrorBox message={error} />
      {puede && (
        <div className="grid gap-2">
          {foto ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/5 px-4 py-2 text-sm">
              <span className="truncate">Foto lista: {foto.name}</span>
              <IconButton label="Quitar foto" onClick={() => setFoto(null)}><X className="h-4 w-4" /></IconButton>
            </div>
          ) : <ElegirFoto ocupado={enviando} onFotos={(f) => setFoto(f[0] ?? null)} />}
          <Textarea rows={3} aria-label="Tu pregunta" placeholder={ambito === "cuadros" ? "Ej.: ¿cómo conecto el contactor de la bomba al reloj?" : "Ej.: ¿por qué coge aire la bomba?"} value={pregunta} onChange={(e) => setPregunta(e.target.value)} />
          <Button variant="primary" className="!py-3" loading={enviando} icon={<Send className="h-4 w-4" />} onClick={enviar}>Preguntar</Button>
          {datos.mensajes.length > 0 && <BotonBorrar texto="Vaciar historial" onBorrar={vaciar} />}
        </div>
      )}
    </div>
  );
}

export function Asistente({ obra }: { obra?: Obra }) {
  const [ambito, setAmbito] = React.useState<Ambito>("general");
  return (
    <div className="grid gap-3">
      <Tabs<Ambito> value={ambito} onChange={setAmbito} items={[{ id: "general", label: "General" }, { id: "cuadros", label: "Cuadros eléctricos" }]} />
      <Conversacion key={`${ambito}-${obra?.id ?? ""}`} obra={obra} ambito={ambito} />
    </div>
  );
}
