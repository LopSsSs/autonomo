"use client";
import * as React from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FileArchive, FileSpreadsheet, Table2 } from "lucide-react";
import { Badge, Button, EmptyState, Modal, Tabs } from "@/components/glass";
import { useToast } from "@/components/providers/toast-provider";
import {
  aCsv,
  blobCsv,
  blobXlsx,
  COLUMNAS_BIENES,
  COLUMNAS_EXPEDIDAS,
  COLUMNAS_RECIBIDAS,
  construirLibros,
  descargarBlob,
  generarPaqueteGestoria,
  generarXlsx,
  libroBienes,
  totalesLibro,
  type ArchivoFactura,
  type ArchivoGasto,
  type Columna,
  type FilaBien,
} from "@/lib/export";
import { tablaAmortizacion, type BienInversion, type Trimestre } from "@/lib/fiscal";
import { anioDe, trimestreDe } from "@/lib/fiscal/util";
import { eur, fechaES, nombreArchivoSeguro, num2 } from "@/lib/utils";
import { Aviso, Bloque, Tabla, Td, Th } from "./comun";
import type { DatosFiscales } from "./calculos";
import { descargarDeStorage, mensajeError } from "./datos";

export type Alcance = "trimestre" | "anio";
type IdLibro = "expedidas" | "recibidas";
type LibroActivo = IdLibro | "bienes";

const LIMITE_FILAS = 200;

interface PropsComunes {
  sb: SupabaseClient;
  empresaId: string;
  empresaNombre: string;
  datos: DatosFiscales;
  anio: number;
  trimestre: Trimestre;
  alcance: Alcance;
}

const etiquetaPeriodo = (anio: number, trimestre: Trimestre, alcance: Alcance) => (alcance === "trimestre" ? `${trimestre}T ${anio}` : `Año ${anio}`);
const enAlcance = (fecha: string, anio: number, trimestre: Trimestre, alcance: Alcance) =>
  anioDe(fecha) === anio && (alcance === "anio" || trimestreDe(fecha) === trimestre);

function extensionDe(ruta: string | null): string {
  const m = /\.([a-zA-Z0-9]{2,5})$/.exec(ruta ?? "");
  return m?.[1]?.toLowerCase() ?? "pdf";
}

/* ------------------------------ Exportación ------------------------------ */

function BarraExportar({ libro, ...p }: PropsComunes & { libro: LibroActivo }) {
  const toast = useToast();
  const [ocupado, setOcupado] = React.useState<"csv" | "xlsx" | "zip" | null>(null);
  const [progreso, setProgreso] = React.useState<[number, number] | null>(null);
  const trimestreLibros = p.alcance === "trimestre" ? p.trimestre : undefined;
  const periodo = etiquetaPeriodo(p.anio, p.trimestre, p.alcance);
  const sufijo = nombreArchivoSeguro(periodo);

  const libros = React.useMemo(() => construirLibros(p.datos, p.anio, trimestreLibros), [p.datos, p.anio, trimestreLibros]);

  async function ejecutar(tipo: "csv" | "xlsx" | "zip", tarea: () => Promise<string>) {
    setOcupado(tipo);
    try {
      toast.ok(await tarea());
    } catch (e) {
      toast.error(`No se pudo exportar: ${mensajeError(e)}`);
    } finally {
      setOcupado(null);
      setProgreso(null);
    }
  }

  const csv = () =>
    ejecutar("csv", async () => {
      const [texto, nombre] =
        libro === "expedidas" ? [aCsv(COLUMNAS_EXPEDIDAS, libros.expedidas), "Libro_Expedidas"]
        : libro === "recibidas" ? [aCsv(COLUMNAS_RECIBIDAS, libros.recibidas), "Libro_Recibidas"]
        : [aCsv(COLUMNAS_BIENES, libros.bienes), "Libro_Bienes_Inversion"];
      descargarBlob(blobCsv(texto), `${nombre}_${sufijo}.csv`);
      return "CSV descargado (separador «;», UTF-8).";
    });

  const xlsx = () =>
    ejecutar("xlsx", async () => {
      const datos = await generarXlsx(libros, { anio: p.anio, periodo, empresa: p.empresaNombre });
      descargarBlob(blobXlsx(datos), `Libros_Registro_${sufijo}.xlsx`);
      return "Excel descargado con las tres hojas.";
    });

  const zip = () =>
    ejecutar("zip", async () => {
      const facturas: ArchivoFactura[] = p.datos.facturas
        .filter((f) => enAlcance(f.fecha, p.anio, p.trimestre, p.alcance))
        .sort((a, b) => a.fecha.localeCompare(b.fecha))
        .map((f) => ({
          numero: f.numero,
          fecha: f.fecha,
          cliente: f.receptor_nombre,
          leer: () => descargarDeStorage(p.sb, "pdfs", `${p.empresaId}/${f.id}.pdf`),
        }));
      const gastos: ArchivoGasto[] = p.datos.gastos
        .filter((g) => enAlcance(g.fecha, p.anio, p.trimestre, p.alcance))
        .sort((a, b) => a.fecha.localeCompare(b.fecha))
        .map((g) => ({
          fecha: g.fecha,
          proveedor: g.proveedor_nombre,
          total: g.total,
          extension: extensionDe(g.archivo_path),
          leer: async () => (g.archivo_path ? descargarDeStorage(p.sb, "tickets", g.archivo_path) : null),
        }));
      const r = await generarPaqueteGestoria({
        anio: p.anio,
        periodo,
        empresa: p.empresaNombre,
        libros,
        facturas,
        gastos,
        onProgreso: (h, t) => setProgreso([h, t]),
      });
      descargarBlob(r.blob, r.nombre);
      const faltan = r.omitidos.length;
      return faltan > 0
        ? `Paquete descargado. ${faltan} documento${faltan === 1 ? "" : "s"} sin archivo (detallados en LEEME.txt).`
        : "Paquete para la gestoría descargado.";
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button icon={<Table2 className="h-4 w-4" />} loading={ocupado === "csv"} disabled={ocupado !== null} onClick={csv}>Exportar CSV</Button>
      <Button icon={<FileSpreadsheet className="h-4 w-4" />} loading={ocupado === "xlsx"} disabled={ocupado !== null} onClick={xlsx}>Exportar Excel</Button>
      <Button variant="primary" icon={<FileArchive className="h-4 w-4" />} loading={ocupado === "zip"} disabled={ocupado !== null} onClick={zip}>
        {progreso ? `Preparando ${progreso[0]}/${progreso[1]}…` : "Paquete gestoría (ZIP)"}
      </Button>
    </div>
  );
}

/* ------------------------------ Tabla de libro ------------------------------ */

function celda<T extends object>(c: Columna<T>, fila: T): React.ReactNode {
  const v = (fila as Record<string, unknown>)[c.clave];
  switch (c.tipo) {
    case "importe": return num2(Number(v));
    case "porcentaje": return `${num2(Number(v))} %`;
    case "entero": return String(v);
    case "fecha": return v ? fechaES(String(v)) : "";
    default: return String(v ?? "");
  }
}

function TablaLibro<T extends object>({ columnas, filas, vacio }: { columnas: Columna<T>[]; filas: T[]; vacio: string }) {
  if (filas.length === 0) return <EmptyState title="Sin registros" text={vacio} />;
  const visibles = filas.slice(0, LIMITE_FILAS);
  const totales = totalesLibro(columnas, filas);
  return (
    <div className="space-y-2">
      <Tabla>
        <thead>
          <tr>{columnas.map((c) => <Th key={c.clave} der={c.tipo === "importe" || c.tipo === "porcentaje" || c.tipo === "entero"}>{c.titulo}</Th>)}</tr>
        </thead>
        <tbody>
          {visibles.map((f, i) => (
            <tr key={i}>
              {columnas.map((c) => (
                <Td key={c.clave} der={c.tipo === "importe" || c.tipo === "porcentaje" || c.tipo === "entero"} className={c.clave === "huella" ? "max-w-[10rem] truncate font-mono text-xs" : undefined}>
                  {celda(c, f)}
                </Td>
              ))}
            </tr>
          ))}
          <tr className="font-semibold">
            {columnas.map((c, i) => (
              <Td key={c.clave} der={c.sumar}>{i === 0 ? "TOTAL" : c.sumar ? num2(totales[c.clave] ?? 0) : ""}</Td>
            ))}
          </tr>
        </tbody>
      </Tabla>
      {filas.length > LIMITE_FILAS && <p className="text-xs text-muted-foreground">Mostrando {LIMITE_FILAS} de {filas.length} filas; la exportación incluye todas. Los totales suman todas las filas.</p>}
    </div>
  );
}

function SelectorAlcance({ alcance, onAlcance, anio, trimestre }: { alcance: Alcance; onAlcance: (a: Alcance) => void; anio: number; trimestre: Trimestre }) {
  return (
    <Tabs<Alcance>
      value={alcance}
      onChange={onAlcance}
      items={[
        { id: "trimestre", label: `${trimestre}T ${anio}` },
        { id: "anio", label: `Año ${anio}` },
      ]}
    />
  );
}

/* ------------------------------ Libros ------------------------------ */

export function TabLibros({ alcance, onAlcance, ...p }: PropsComunes & { onAlcance: (a: Alcance) => void }) {
  const [libro, setLibro] = React.useState<IdLibro>("expedidas");
  const libros = React.useMemo(() => construirLibros(p.datos, p.anio, alcance === "trimestre" ? p.trimestre : undefined), [p.datos, p.anio, p.trimestre, alcance]);
  const periodo = etiquetaPeriodo(p.anio, p.trimestre, alcance);
  const sinPdf = p.datos.facturas.length > 0;

  return (
    <div className="space-y-4">
      <Bloque titulo="Exportar para la gestoría" derecha={<Badge tone="info">{periodo}</Badge>}>
        <div className="flex flex-wrap items-center gap-3">
          <SelectorAlcance alcance={alcance} onAlcance={onAlcance} anio={p.anio} trimestre={p.trimestre} />
        </div>
        <BarraExportar libro={libro} alcance={alcance} {...p} />
        <p className="text-xs text-muted-foreground">
          CSV: libro visible, separador «;», decimales con coma y UTF-8 con BOM (Excel en español). Excel: Expedidas, Recibidas y Bienes de inversión. ZIP: libros + PDF de facturas emitidas
          {sinPdf ? " (solo las que tienen PDF guardado)" : ""} + justificantes de gastos renombrados <span className="num">AAAA-MM-DD_Proveedor_Importe</span>.
        </p>
      </Bloque>

      <Tabs<IdLibro>
        value={libro}
        onChange={setLibro}
        items={[
          { id: "expedidas", label: "Expedidas", count: libros.expedidas.length },
          { id: "recibidas", label: "Recibidas", count: libros.recibidas.length },
        ]}
      />
      <Bloque titulo={libro === "expedidas" ? "Libro registro de facturas expedidas" : "Libro registro de facturas recibidas"}>
        {libro === "expedidas" ? (
          <TablaLibro columnas={COLUMNAS_EXPEDIDAS} filas={libros.expedidas} vacio="No hay facturas emitidas en este periodo." />
        ) : (
          <TablaLibro columnas={COLUMNAS_RECIBIDAS} filas={libros.recibidas} vacio="No hay gastos validados en este periodo." />
        )}
      </Bloque>
    </div>
  );
}

/* ------------------------------ Bienes de inversión ------------------------------ */

export function TabBienes({ alcance, onAlcance, ...p }: PropsComunes & { onAlcance: (a: Alcance) => void }) {
  const [abierto, setAbierto] = React.useState<{ bien: BienInversion; fila: FilaBien } | null>(null);
  const pares = React.useMemo(
    () =>
      p.datos.bienes
        .map((b) => ({ bien: b as BienInversion, fila: libroBienes([b], p.anio)[0] }))
        .filter((x): x is { bien: BienInversion; fila: FilaBien } => x.fila !== undefined),
    [p.datos.bienes, p.anio],
  );
  const filas = pares.map((x) => x.fila);

  return (
    <div className="space-y-4">
      <Bloque titulo="Exportar" derecha={<Badge tone="info">Ejercicio {p.anio}</Badge>}>
        <SelectorAlcance alcance={alcance} onAlcance={onAlcance} anio={p.anio} trimestre={p.trimestre} />
        <BarraExportar libro="bienes" alcance={alcance} {...p} />
      </Bloque>

      <Bloque titulo={`Bienes de inversión · amortización ${p.anio}`}>
        {pares.length === 0 ? (
          <EmptyState title="Sin bienes de inversión" text="Los equipos de más de 3.005,06 € o con vida útil superior a un año se amortizan y aparecen aquí." />
        ) : (
          <>
            <Aviso>Amortización lineal con prorrata por meses desde el mes de adquisición. El 130 usa la parte devengada hasta el trimestre.</Aviso>
            <Tabla>
              <thead>
                <tr><Th>Bien</Th><Th>Adquisición</Th><Th der>Valor</Th><Th der>Vida útil</Th><Th der>Coef.</Th><Th der>Ejercicio</Th><Th der>Acumulada</Th><Th der>Valor neto</Th><Th /></tr>
              </thead>
              <tbody>
                {pares.map(({ bien, fila }) => (
                  <tr key={bien.id}>
                    <Td>{fila.descripcion}{fila.fechaBaja && <Badge tone="neutral" className="ml-2">Baja {fechaES(fila.fechaBaja)}</Badge>}</Td>
                    <Td>{fechaES(fila.fechaAdquisicion)}</Td>
                    <Td der>{eur(fila.valorAdquisicion)}</Td>
                    <Td der>{fila.vidaUtil} años</Td>
                    <Td der>{num2(fila.coefPct)} %</Td>
                    <Td der>{eur(fila.amortizacionEjercicio)}</Td>
                    <Td der>{eur(fila.amortizacionAcumulada)}</Td>
                    <Td der>{eur(fila.valorNeto)}</Td>
                    <Td><Button variant="ghost" icon={<Table2 className="h-4 w-4" />} aria-label={`Ver cuadro de amortización de ${fila.descripcion}`} onClick={() => setAbierto({ bien, fila })}>Cuadro</Button></Td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <Td>TOTAL</Td><Td /><Td der>{eur(totalesLibro(COLUMNAS_BIENES, filas).valorAdquisicion ?? 0)}</Td><Td /><Td />
                  <Td der>{eur(totalesLibro(COLUMNAS_BIENES, filas).amortizacionEjercicio ?? 0)}</Td>
                  <Td der>{eur(totalesLibro(COLUMNAS_BIENES, filas).amortizacionAcumulada ?? 0)}</Td>
                  <Td der>{eur(totalesLibro(COLUMNAS_BIENES, filas).valorNeto ?? 0)}</Td><Td />
                </tr>
              </tbody>
            </Tabla>
          </>
        )}
      </Bloque>

      <Modal open={abierto !== null} onClose={() => setAbierto(null)} title={abierto ? `Cuadro de amortización · ${abierto.fila.descripcion}` : undefined} size="lg">
        {abierto && (
          <Tabla>
            <thead><tr><Th>Ejercicio</Th><Th der>Meses</Th><Th der>Cuota</Th><Th der>Acumulada</Th><Th der>Valor neto</Th></tr></thead>
            <tbody>
              {tablaAmortizacion(abierto.bien).map((f) => (
                <tr key={f.anio} className={f.anio === p.anio ? "font-semibold" : undefined}>
                  <Td>{f.anio}</Td><Td der>{f.meses}</Td><Td der>{eur(f.cuota)}</Td><Td der>{eur(f.acumulada)}</Td><Td der>{eur(f.valorNeto)}</Td>
                </tr>
              ))}
            </tbody>
          </Tabla>
        )}
      </Modal>
    </div>
  );
}
