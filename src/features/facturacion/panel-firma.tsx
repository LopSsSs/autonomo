"use client";
import * as React from "react";
import { Copy, PenLine, RefreshCw, Share2 } from "lucide-react";
import { Badge, Button, Card, ErrorBox, Spinner, type Tone } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { fechaES } from "@/lib/utils";
import { mensajeError } from "./datos";
import type { Documento, EnlaceFirma } from "./tipos";

type EnlaceConFirma = EnlaceFirma & { firma_data: string | null };

const TONO: Record<EnlaceFirma["estado"], Tone> = { pendiente: "warn", aceptado: "ok", rechazado: "bad" };
const ETQ: Record<EnlaceFirma["estado"], string> = { pendiente: "Pendiente de firma", aceptado: "Aceptado", rechazado: "Rechazado" };

function urlFirma(token: string): string {
  return `${window.location.origin}/p/${token}`;
}
function fechaHora(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${fechaES(iso)} ${d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Enlace público de firma de un presupuesto y estado de la respuesta del cliente. */
export function PanelFirma({ doc, onActualizado }: { doc: Documento; onActualizado?: () => void | Promise<void> }) {
  const sb = useSupabase();
  const toast = useToast();
  const [enlaces, setEnlaces] = React.useState<EnlaceConFirma[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [creando, setCreando] = React.useState(false);

  const cargar = React.useCallback(async () => {
    const { data, error: e } = await sb.from("enlaces_firma").select("*").eq("documento_id", doc.id).order("created_at", { ascending: false });
    if (e) setError(mensajeError(e));
    else setEnlaces((data ?? []) as EnlaceConFirma[]);
  }, [sb, doc.id]);

  React.useEffect(() => {
    void cargar();
  }, [cargar]);

  const crear = async () => {
    setCreando(true);
    setError(null);
    const { error: e } = await sb.rpc("crear_enlace_firma", { p_doc: doc.id });
    setCreando(false);
    if (e) return setError(mensajeError(e));
    toast.ok("Enlace de firma creado");
    await cargar();
  };

  const copiar = async (token: string) => {
    try {
      await navigator.clipboard.writeText(urlFirma(token));
      toast.ok("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar; selecciona el enlace y cópialo a mano");
    }
  };
  const compartir = async (token: string) => {
    const url = urlFirma(token);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Presupuesto ${doc.numero_completo ?? ""}`.trim(), text: "Revisa y firma el presupuesto:", url });
        return;
      } catch {
        return; // el usuario canceló
      }
    }
    await copiar(token);
  };
  const actualizar = async () => {
    await cargar();
    await onActualizado?.();
  };

  const vigente = enlaces?.find((e) => e.estado === "pendiente" && new Date(e.expira_at) > new Date());

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><PenLine className="h-4 w-4" /> Firma del cliente</h3>
        <div className="flex gap-2">
          <Button icon={<RefreshCw className="h-4 w-4" />} onClick={actualizar} aria-label="Actualizar estado de la firma">Actualizar</Button>
          <Button variant="primary" loading={creando} onClick={crear}>{vigente ? "Generar otro enlace" : "Enlace de firma"}</Button>
        </div>
      </div>
      <ErrorBox message={error} />
      {enlaces === null ? (
        <Spinner />
      ) : enlaces.length === 0 ? (
        <p className="text-sm text-muted-foreground">Crea un enlace para que tu cliente revise el presupuesto y lo acepte o rechace con su firma manuscrita. El enlace caduca a los 30 días.</p>
      ) : (
        <ul className="grid gap-3">
          {enlaces.map((e) => {
            const caducado = e.estado === "pendiente" && new Date(e.expira_at) < new Date();
            return (
              <li key={e.id} className="glass-card grid gap-2 !p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone={caducado ? "neutral" : TONO[e.estado]}>{caducado ? "Caducado" : ETQ[e.estado]}</Badge>
                  <span className="text-xs text-muted-foreground">Creado {fechaHora(e.created_at)} · caduca {fechaES(e.expira_at)}</span>
                </div>
                {e.estado === "pendiente" && !caducado && (
                  <>
                    <input readOnly value={urlFirma(e.token)} aria-label="Enlace de firma" onFocus={(ev) => ev.currentTarget.select()} className="glass-input num text-xs" />
                    <div className="flex flex-wrap gap-2">
                      <Button icon={<Copy className="h-4 w-4" />} onClick={() => copiar(e.token)}>Copiar</Button>
                      <Button icon={<Share2 className="h-4 w-4" />} onClick={() => compartir(e.token)}>Compartir</Button>
                    </div>
                  </>
                )}
                {e.estado !== "pendiente" && (
                  <dl className="grid gap-1 text-sm sm:grid-cols-2">
                    <Dato k="Firmante" v={e.firmante_nombre} />
                    <Dato k="NIF" v={e.firmante_nif} />
                    <Dato k="Fecha y hora" v={fechaHora(e.respondido_at)} />
                    <Dato k="Dirección IP" v={e.ip} />
                  </dl>
                )}
                {e.estado === "aceptado" && e.firma_data && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={e.firma_data} alt={`Firma de ${e.firmante_nombre ?? "el cliente"}`} className="h-24 w-auto max-w-full self-start rounded-xl bg-white p-1" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Dato({ k, v }: { k: string; v: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="num">{v || "—"}</dd>
    </div>
  );
}
