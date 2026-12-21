"use client";
import * as React from "react";
import Link from "next/link";
import {
  Calculator,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Paperclip,
  RefreshCw,
  Upload,
  UserPlus,
} from "lucide-react";
import { Badge, Button, Spinner } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura } from "@/components/solo-escritura";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg } from "@/features/panel/comun";
import {
  carpetaRespuesta,
  copiarAdjuntosRespuestaACliente,
  subirPdfACarpeta,
  type ArchivoAdjunto,
} from "@/lib/adjuntos/storage";
import type { RespuestaConToma } from "./datos";

type RespApiAdjuntos = {
  archivos?: ArchivoAdjunto[];
  imapConfigurado?: boolean;
  sincronizado?: boolean;
  aviso?: string;
  error?: string;
};

function formatearTamano(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extraerTelefonoNif(texto: string): { telefono: string | null; nif: string | null } {
  const tel = texto.match(/(?:\+34[\s-]?)?([6789]\d{2}[\s.-]?\d{3}[\s.-]?\d{3})\b/)?.[1]?.replace(/[\s.-]/g, "") ?? null;
  const nif = texto.match(/\b([ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]|\d{8}[A-Z])\b/i)?.[1]?.toUpperCase() ?? null;
  return { telefono: tel, nif };
}

export function BloqueAdjuntosCliente({ respuesta }: { respuesta: RespuestaConToma }) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const toast = useToast();
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const [archivos, setArchivos] = React.useState<ArchivoAdjunto[]>([]);
  const [cargando, setCargando] = React.useState(false);
  const [subiendo, setSubiendo] = React.useState(false);
  const [avisoImap, setAvisoImap] = React.useState<string | null>(null);

  const [clienteExistente, setClienteExistente] = React.useState<{ id: string; nombre: string } | null>(null);
  const [guardandoCliente, setGuardandoCliente] = React.useState(false);

  const cargarAdjuntos = React.useCallback(
    async (sincronizar: boolean) => {
      setCargando(true);
      setAvisoImap(null);
      try {
        const res = await fetch(
          `/api/campanas/adjuntos?respuestaId=${encodeURIComponent(respuesta.id)}${sincronizar ? "&sincronizar=1" : ""}`,
          { cache: "no-store" },
        );
        const data = (await res.json()) as RespApiAdjuntos;
        if (!res.ok) throw new Error(data.error || "No se pudieron cargar los adjuntos");
        setArchivos(data.archivos ?? []);
        if (data.aviso) setAvisoImap(data.aviso);
      } catch (e) {
        setAvisoImap(errMsg(e));
      } finally {
        setCargando(false);
      }
    },
    [respuesta.id],
  );

  const comprobarCliente = React.useCallback(async () => {
    const email = (respuesta.de_email || "").trim().toLowerCase();
    if (!email) {
      setClienteExistente(null);
      return;
    }
    const { data } = await sb
      .from("terceros")
      .select("id,nombre")
      .eq("empresa_id", empresa.id)
      .ilike("email", email)
      .limit(1)
      .maybeSingle();
    setClienteExistente(data ? (data as { id: string; nombre: string }) : null);
  }, [sb, empresa.id, respuesta.de_email]);

  React.useEffect(() => {
    void cargarAdjuntos(false);
    void comprobarCliente();
  }, [cargarAdjuntos, comprobarCliente]);

  async function subirPdfManual(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Solo se admiten archivos PDF");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("El PDF supera los 10 MB permitidos");
      return;
    }
    setSubiendo(true);
    try {
      await subirPdfACarpeta(sb, carpetaRespuesta(empresa.id, respuesta.id), file);
      if (clienteExistente) {
        await copiarAdjuntosRespuestaACliente(sb, empresa.id, respuesta.id, clienteExistente.id);
      }
      await cargarAdjuntos(false);
      toast.ok("PDF guardado en el correo");
    } catch (err) {
      toast.error(`Error al subir PDF: ${errMsg(err)}`);
    } finally {
      setSubiendo(false);
    }
  }

  async function guardarComoCliente() {
    setGuardandoCliente(true);
    try {
      let terceroId = clienteExistente?.id ?? null;
      const nombreLimpio = (respuesta.de_nombre || respuesta.de_email.split("@")[0] || "Cliente").trim();

      if (!terceroId) {
        const { telefono, nif } = extraerTelefonoNif(`${respuesta.asunto ?? ""}\n${respuesta.texto ?? ""}`);
        const notas = [
          respuesta.asunto ? `Asunto correo: ${respuesta.asunto}` : null,
          respuesta.texto ? `Mensaje inicial: ${respuesta.texto.slice(0, 500)}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        const { data, error } = await sb
          .from("terceros")
          .insert({
            empresa_id: empresa.id,
            tipo: "cliente",
            nombre: nombreLimpio,
            persona_contacto: respuesta.de_nombre || null,
            nif,
            email: respuesta.de_email.trim().toLowerCase(),
            telefono,
            pais: "ES",
            condiciones_pago_dias: 30,
            recargo_equivalencia: false,
            notas: notas || null,
          })
          .select("id,nombre")
          .single();
        if (error) throw error;
        const nuevo = data as { id: string; nombre: string };
        terceroId = nuevo.id;
        setClienteExistente(nuevo);
      }

      const copiados = await copiarAdjuntosRespuestaACliente(sb, empresa.id, respuesta.id, terceroId);
      toast.ok(
        copiados > 0
          ? `Cliente guardado con ${copiados} PDF${copiados === 1 ? "" : "s"} adjunto${copiados === 1 ? "" : "s"}`
          : "Cliente guardado en la pestaña Clientes",
      );
    } catch (err) {
      toast.error(`No se pudo guardar el cliente: ${errMsg(err)}`);
    } finally {
      setGuardandoCliente(false);
    }
  }

  const hrefCotizar = `/presupuestos?respuestaId=${encodeURIComponent(respuesta.id)}${
    clienteExistente ? `&clienteId=${encodeURIComponent(clienteExistente.id)}` : ""
  }`;

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-3.5">
      {/* Barra de acciones: Cliente + Cotizador */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SoloEscritura>
            {clienteExistente ? (
              <>
                <Badge tone="ok">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Cliente guardado
                </Badge>
                <Link href={`/clientes/${clienteExistente.id}`} className="glass-btn !px-3 !py-1.5 !text-xs">
                  Ver ficha
                </Link>
                {archivos.length > 0 && (
                  <Button
                    variant="ghost"
                    className="!px-2.5 !py-1.5 !text-xs"
                    loading={guardandoCliente}
                    onClick={() => void guardarComoCliente()}
                  >
                    Copiar PDFs al cliente
                  </Button>
                )}
              </>
            ) : (
              <Button
                variant="primary"
                className="!px-3 !py-1.5 !text-xs"
                icon={<UserPlus className="h-3.5 w-3.5" />}
                loading={guardandoCliente}
                onClick={() => void guardarComoCliente()}
              >
                Marcar como cliente
              </Button>
            )}
          </SoloEscritura>
        </div>

        <Link href={hrefCotizar} className="glass-btn !px-3 !py-1.5 !text-xs">
          <Calculator className="h-3.5 w-3.5 text-naranja-300" />
          Generar presupuesto
        </Link>
      </div>

      {/* Adjuntos PDF del correo */}
      <div className="border-t border-white/10 pt-2.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground/90">
            <Paperclip className="h-3.5 w-3.5 text-naranja-300" />
            Archivos adjuntos ({archivos.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="ghost"
              className="!px-2.5 !py-1 !text-xs"
              icon={<RefreshCw className={`h-3 w-3 ${cargando ? "animate-spin" : ""}`} />}
              disabled={cargando}
              onClick={() => void cargarAdjuntos(true)}
            >
              Buscar en buzón
            </Button>
            <SoloEscritura>
              <input
                ref={inputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => void subirPdfManual(e)}
              />
              <Button
                variant="ghost"
                className="!px-2.5 !py-1 !text-xs"
                icon={<Upload className="h-3 w-3" />}
                loading={subiendo}
                onClick={() => inputRef.current?.click()}
              >
                Adjuntar PDF
              </Button>
            </SoloEscritura>
          </div>
        </div>

        {cargando && archivos.length === 0 ? (
          <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
            <Spinner className="h-3.5 w-3.5" /> Comprobando adjuntos…
          </div>
        ) : archivos.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No hay PDFs adjuntos guardados para este correo. Pulsa «Buscar en buzón» o «Adjuntar PDF».
          </p>
        ) : (
          <ul className="space-y-1.5">
            {archivos.map((a) => (
              <li
                key={a.ruta}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-naranja-300" />
                  <span className="truncate font-medium">{a.nombre}</span>
                  {a.tamano > 0 && <span className="shrink-0 text-muted-foreground">{formatearTamano(a.tamano)}</span>}
                </div>
                {a.url && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-btn !px-2.5 !py-1 !text-[11px]"
                    >
                      <ExternalLink className="h-3 w-3" /> Ver
                    </a>
                    <a
                      href={a.url}
                      download={a.nombre}
                      className="glass-btn-ghost !px-2 !py-1 !text-[11px]"
                      title="Descargar"
                    >
                      <Download className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {avisoImap && <p className="mt-2 text-[11px] text-orange-200/90">{avisoImap}</p>}
      </div>
    </div>
  );
}
