"use client";
import * as React from "react";
import { ArrowLeft, ArrowRight, Camera, FileText, PencilLine, ScanLine, Trash2, Upload } from "lucide-react";
import { Button, IconButton, Modal, Spinner } from "@/components/glass";
import { useEmpresa } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { mensajeError } from "@/lib/offline/queue";
import { procesarImagen } from "@/lib/scanner/imagen";
import dynamic from "next/dynamic";
import { contarPaginasPdf, empaquetarPdf, type PaginaEntrada } from "@/lib/scanner/pdf";
import type { BorradorGasto, OcrGuardado } from "@/lib/scanner/tipos";
import { hoyISO } from "@/lib/utils";
import { nuevoUuid } from "./guardar";
// OCR (tesseract + zod + parser) y revisión se descargan al escanear, no al abrir Gastos.
const cargarOcr = () => import("@/lib/scanner/ocr");
const RevisionGasto = dynamic(() => import("./revision-gasto").then((m) => m.RevisionGasto), { ssr: false });
import { borradorDesdeParseo, borradorVacio } from "./reglas";

const MAX_PAGINAS = 20;
const MAX_ARCHIVO = 15 * 1024 * 1024;
const MAX_PDF_FINAL = 10 * 1024 * 1024; // límite del bucket `tickets`

interface Pagina {
  id: string;
  tipo: "imagen" | "pdf";
  nombre: string;
  /** JPEG ya mejorado (imagen) o el PDF original. */
  blob: Blob;
  /** Miniatura (solo imágenes). */
  url?: string;
  paginasPdf?: number;
}

interface DatosRevision {
  borrador: BorradorGasto;
  avisos: string[];
  pdf: Blob;
  paginas: number;
  ocr: OcrGuardado;
}

export interface PropsEscaner {
  /** Se llama tras guardar (o dejar en la cola offline) un gasto. */
  onGuardado?: (r: { encolado: boolean; id: string }) => void;
  /** Abre el escáner nada más montar (enlace `?escanear=1`). */
  abrirAlMontar?: boolean;
  etiqueta?: string;
  variante?: "primary" | "glass";
  className?: string;
}

const esPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

export function ExpenseScannerButton({ onGuardado, abrirAlMontar = false, etiqueta = "Escanear gasto", variante = "primary", className }: PropsEscaner) {
  const { empresa } = useEmpresa();
  const toast = useToast();
  const [abierto, setAbierto] = React.useState(false);
  const [paginas, setPaginas] = React.useState<Pagina[]>([]);
  const [anadiendo, setAnadiendo] = React.useState(0);
  const [fase, setFase] = React.useState<"reposo" | "pdf" | "ocr">("reposo");
  const [progreso, setProgreso] = React.useState({ fraccion: 0, etiqueta: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [revision, setRevision] = React.useState<DatosRevision | null>(null);
  const camaraRef = React.useRef<HTMLInputElement>(null);
  const archivoRef = React.useRef<HTMLInputElement>(null);
  const paginasRef = React.useRef<Pagina[]>([]);
  paginasRef.current = paginas;

  React.useEffect(() => {
    if (abrirAlMontar) setAbierto(true);
  }, [abrirAlMontar]);

  const ocrUsado = React.useRef(false);
  // Libera miniaturas y el worker de tesseract al desmontar.
  React.useEffect(
    () => () => {
      paginasRef.current.forEach((p) => p.url && URL.revokeObjectURL(p.url));
      if (ocrUsado.current) void cargarOcr().then((m) => m.liberarOcr());
    },
    [],
  );

  const vaciar = React.useCallback(() => {
    paginasRef.current.forEach((p) => p.url && URL.revokeObjectURL(p.url));
    setPaginas([]);
    setError(null);
  }, []);

  const anadirArchivos = async (lista: FileList | null) => {
    if (!lista || lista.length === 0) return;
    setError(null);
    const archivos = Array.from(lista);
    setAnadiendo((n) => n + archivos.length);
    for (const f of archivos) {
      try {
        if (paginasRef.current.length >= MAX_PAGINAS) throw new Error(`Máximo ${MAX_PAGINAS} páginas por gasto`);
        if (f.size > MAX_ARCHIVO) throw new Error("Pesa más de 15 MB");
        let nueva: Pagina;
        if (esPdf(f)) {
          const n = await contarPaginasPdf(new Uint8Array(await f.arrayBuffer())).catch(() => {
            throw new Error("El PDF está dañado o protegido con contraseña");
          });
          nueva = { id: nuevoUuid(), tipo: "pdf", nombre: f.name, blob: f, paginasPdf: n };
        } else if (f.type.startsWith("image/")) {
          const img = await procesarImagen(f);
          nueva = { id: nuevoUuid(), tipo: "imagen", nombre: f.name, blob: img.blob, url: URL.createObjectURL(img.blob) };
        } else {
          throw new Error("Formato no admitido (usa PDF, JPG, PNG o WEBP)");
        }
        paginasRef.current = [...paginasRef.current, nueva];
        setPaginas(paginasRef.current);
      } catch (e) {
        toast.error(`${f.name}: ${mensajeError(e)}`);
      } finally {
        setAnadiendo((n) => n - 1);
      }
    }
  };

  const mover = (i: number, d: -1 | 1) =>
    setPaginas((prev) => {
      const j = i + d;
      if (j < 0 || j >= prev.length) return prev;
      const c = [...prev];
      [c[i], c[j]] = [c[j]!, c[i]!];
      return c;
    });

  const quitar = (id: string) =>
    setPaginas((prev) => {
      prev.find((p) => p.id === id)?.url && URL.revokeObjectURL(prev.find((p) => p.id === id)!.url!);
      return prev.filter((p) => p.id !== id);
    });

  const procesar = async (leer: boolean) => {
    if (paginas.length === 0 || fase !== "reposo") return;
    setError(null);
    try {
      setFase("pdf");
      setProgreso({ fraccion: 0, etiqueta: "Creando el PDF…" });
      const entradas: PaginaEntrada[] = [];
      for (const p of paginas) {
        entradas.push({ tipo: p.tipo === "pdf" ? "pdf" : "jpeg", bytes: new Uint8Array(await p.blob.arrayBuffer()) });
      }
      const { bytes, paginas: n } = await empaquetarPdf(entradas);
      if (bytes.byteLength > MAX_PDF_FINAL) throw new Error("El PDF resultante supera 10 MB: quita páginas o usa fotos en vez de PDF pesados.");
      const pdf = new Blob([bytes as BlobPart], { type: "application/pdf" });

      let ocr: OcrGuardado = { motor: "manual", modelo: "manual", confianza: 0, avisos: [], texto: "", parseo: null };
      let borrador = borradorVacio(hoyISO());
      let avisos: string[] = [];
      if (leer) {
        setFase("ocr");
        setProgreso({ fraccion: 0, etiqueta: "Preparando la lectura…" });
        ocrUsado.current = true;
        const salida = await (await cargarOcr()).ejecutarOcr({
          pdf,
          imagenes: paginas.filter((p) => p.tipo === "imagen").map((p) => p.blob),
          hayPaginasPdf: paginas.some((p) => p.tipo === "pdf"),
          nifEmpresa: empresa.nif,
          alProgreso: (fraccion, etiqueta) => setProgreso({ fraccion, etiqueta }),
        }).catch((e) => ({ resultado: null, parseado: null, avisos: [mensajeError(e)] }));
        avisos = salida.avisos;
        if (salida.parseado) {
          borrador = borradorDesdeParseo(salida.parseado, hoyISO());
          if (salida.parseado.confianza < 0.5) avisos = [`Lectura poco fiable (${Math.round(salida.parseado.confianza * 100)} %): comprueba cada campo.`, ...avisos];
        } else {
          borrador = { ...borrador, validado: false };
        }
        ocr = {
          motor: salida.resultado?.motor ?? "manual",
          modelo: salida.resultado?.modelo ?? "manual",
          confianza: salida.resultado?.confianza ?? 0,
          avisos,
          texto: salida.resultado?.texto ?? "",
          parseo: salida.parseado,
        };
      }
      setRevision({ borrador, avisos, pdf, paginas: n, ocr });
      setAbierto(false);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setFase("reposo");
    }
  };

  const ocupado = fase !== "reposo";

  return (
    <>
      <Button variant={variante} icon={<ScanLine className="h-4 w-4" />} className={className} onClick={() => setAbierto(true)}>
        {etiqueta}
      </Button>

      <input ref={camaraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void anadirArchivos(e.target.files); e.target.value = ""; }} />
      <input ref={archivoRef} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void anadirArchivos(e.target.files); e.target.value = ""; }} />

      <Modal
        open={abierto}
        onClose={() => !ocupado && setAbierto(false)}
        title="Escanear gasto"
        size="lg"
        footer={
          <>
            {paginas.length > 0 && <Button variant="ghost" onClick={vaciar} disabled={ocupado} className="mr-auto">Descartar todo</Button>}
            <Button variant="ghost" onClick={() => setAbierto(false)} disabled={ocupado}>Cerrar</Button>
            <Button icon={<PencilLine className="h-4 w-4" />} onClick={() => procesar(false)} disabled={paginas.length === 0 || ocupado || anadiendo > 0}>
              Rellenar a mano
            </Button>
            <Button variant="primary" icon={<ScanLine className="h-4 w-4" />} onClick={() => procesar(true)} loading={ocupado} disabled={paginas.length === 0 || anadiendo > 0}>
              Leer y revisar
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Haz una foto del ticket o sube el PDF o la imagen. Si el documento tiene varias páginas, añade una foto por página: se unen en un solo PDF.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button icon={<Camera className="h-4 w-4" />} onClick={() => camaraRef.current?.click()} disabled={ocupado} className="!py-3.5">
            {paginas.length > 0 ? "Añadir otra página" : "Hacer foto"}
          </Button>
          <Button icon={<Upload className="h-4 w-4" />} onClick={() => archivoRef.current?.click()} disabled={ocupado} className="!py-3.5">
            Subir archivo
          </Button>
        </div>

        {(paginas.length > 0 || anadiendo > 0) && (
          <ul className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4" aria-label="Páginas del documento">
            {paginas.map((p, i) => (
              <li key={p.id} className="glass-card relative aspect-[3/4] overflow-hidden !p-0">
                {p.tipo === "imagen" && p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt={`Página ${i + 1}`} className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center content-center gap-1 px-2 text-center">
                    <FileText className="h-8 w-8 text-muted-foreground" />
                    <span className="line-clamp-2 break-all text-[11px] text-muted-foreground">{p.nombre}</span>
                    <span className="text-[11px] font-semibold">PDF · {p.paginasPdf} {p.paginasPdf === 1 ? "pág." : "págs."}</span>
                  </div>
                )}
                <span className="absolute left-1.5 top-1.5 z-[4] rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold">{i + 1}</span>
                <div className="absolute inset-x-1 bottom-1 z-[4] flex justify-between gap-1">
                  <IconButton label={`Mover la página ${i + 1} antes`} className="!h-8 !w-8" disabled={i === 0 || ocupado} onClick={() => mover(i, -1)}>
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton label={`Eliminar la página ${i + 1}`} className="!h-8 !w-8" disabled={ocupado} onClick={() => quitar(p.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton label={`Mover la página ${i + 1} después`} className="!h-8 !w-8" disabled={i === paginas.length - 1 || ocupado} onClick={() => mover(i, 1)}>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
              </li>
            ))}
            {Array.from({ length: anadiendo }, (_, k) => (
              <li key={`espera-${k}`} className="glass-card grid aspect-[3/4] place-items-center !p-0" aria-label="Procesando imagen">
                <Spinner />
              </li>
            ))}
          </ul>
        )}

        {ocupado && (
          <div className="mt-4" role="status" aria-live="polite">
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${Math.round(Math.max(0.04, progreso.fraccion) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{progreso.etiqueta}</p>
          </div>
        )}
        {error && <div className="mt-4 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}
      </Modal>

      {revision && (
        <RevisionGasto
          borradorInicial={revision.borrador}
          avisosIniciales={revision.avisos}
          pdf={revision.pdf}
          paginas={revision.paginas}
          ocr={revision.ocr}
          onClose={() => {
            setRevision(null);
            setAbierto(true);
          }}
          onGuardado={(r) => {
            setRevision(null);
            vaciar();
            onGuardado?.(r);
          }}
        />
      )}
    </>
  );
}
