"use client";
import * as React from "react";
import { FileSpreadsheet, Sparkles, Upload } from "lucide-react";
import { Badge, Button, ErrorBox, Field, Modal, Select, Spinner } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import {
  construirContactos,
  detectarColumnas,
  letraColumna,
  type Mapa,
} from "@/lib/campanas/importar";
import { normalizarEmail } from "@/lib/campanas/plantilla";
import {
  LOTE_INSERCION,
  cargarBajas,
  cargarYaEnviados,
  dividirEnLotes,
  leerArchivoContactos,
} from "./datos";

export type ResultadoImportarModal = {
  archivo: string;
  procesados: number;
  bajas: number;
  yaEnviados: number;
  duplicados: number;
  invalidos: number;
  limpiarIa: boolean;
  emailsImportados: string[];
};

type Props = {
  abierto: boolean;
  onCerrar: () => void;
  onImportado: (resumen: ResultadoImportarModal) => void;
  /** Si es false, oculta la casilla de limpieza IA (p. ej. cuando se gestiona desde «Nueva campaña»). */
  mostrarLimpiezaIa?: boolean;
};

const MAPA_VACIO: Mapa = { email: -1, nombre: -1, empresa: -1, telefono: -1, telefono2: -1 };

function etiquetaColumna(filas: readonly string[][], indice: number, tieneCabecera: boolean): string {
  const letra = letraColumna(indice);
  const cab = tieneCabecera ? (filas[0]?.[indice] ?? "").trim() : "";
  if (cab) return `${letra} — ${cab.slice(0, 42)}`;
  const inicio = tieneCabecera ? 1 : 0;
  for (let r = inicio; r < Math.min(filas.length, inicio + 30); r++) {
    const ejemplo = (filas[r]?.[indice] ?? "").trim();
    if (ejemplo) return `${letra} — ej. «${ejemplo.slice(0, 36)}»`;
  }
  return `${letra} — (vacía)`;
}

export function ModalImportarContactos({
  abierto,
  onCerrar,
  onImportado,
  mostrarLimpiezaIa = true,
}: Props) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const puedeEscribir = usePuedeEscribir();
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const [archivoNombre, setArchivoNombre] = React.useState("");
  const [filas, setFilas] = React.useState<string[][]>([]);
  const [ancho, setAncho] = React.useState(0);
  const [cabecera, setCabecera] = React.useState(true);
  const [mapa, setMapa] = React.useState<Mapa>(MAPA_VACIO);
  const [limpiarIa, setLimpiarIa] = React.useState(true);

  const [cargandoFiltros, setCargandoFiltros] = React.useState(false);
  const [leyendoArchivo, setLeyendoArchivo] = React.useState(false);
  const [bajas, setBajas] = React.useState<Set<string>>(() => new Set());
  const [yaEnviados, setYaEnviados] = React.useState<Set<string>>(() => new Set());

  const [importando, setImportando] = React.useState(false);
  const [progreso, setProgreso] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!abierto) return;
    setArchivoNombre("");
    setFilas([]);
    setAncho(0);
    setCabecera(true);
    setMapa(MAPA_VACIO);
    setLimpiarIa(true);
    setLeyendoArchivo(false);
    setImportando(false);
    setProgreso(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";

    let cancelado = false;
    setCargandoFiltros(true);
    Promise.all([cargarBajas(sb, empresa.id), cargarYaEnviados(sb, empresa.id)])
      .then(([bs, env]) => {
        if (cancelado) return;
        setBajas(new Set(bs.map((b) => normalizarEmail(b.email))));
        setYaEnviados(env);
      })
      .catch((e: unknown) => {
        if (cancelado) return;
        setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelado) setCargandoFiltros(false);
      });

    return () => {
      cancelado = true;
    };
  }, [abierto, empresa.id, sb]);

  const alElegirArchivo = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = ev.target.files?.[0];
    if (!archivo) return;
    setError(null);
    setLeyendoArchivo(true);
    setArchivoNombre(archivo.name);
    try {
      const matriz = await leerArchivoContactos(archivo);
      if (matriz.length === 0) {
        setFilas([]);
        setAncho(0);
        setMapa(MAPA_VACIO);
        setError("El archivo está vacío o no contiene filas legibles.");
        return;
      }
      const det = detectarColumnas(matriz);
      setFilas(matriz);
      setAncho(det.ancho);
      setCabecera(det.cabecera);
      setMapa(det.mapa);
    } catch (e: unknown) {
      setFilas([]);
      setAncho(0);
      setMapa(MAPA_VACIO);
      setError(errMsg(e));
    } finally {
      setLeyendoArchivo(false);
    }
  };

  const opcionesColumna = React.useMemo(
    () => Array.from({ length: ancho }, (_, i) => ({ i, label: etiquetaColumna(filas, i, cabecera) })),
    [filas, ancho, cabecera],
  );

  const resultado = React.useMemo(() => {
    if (filas.length === 0 || mapa.email < 0) return null;
    return construirContactos(filas, { cabecera, mapa }, { bajas, yaEnviados });
  }, [filas, cabecera, mapa, bajas, yaEnviados]);

  const actualizarMapa = (campo: keyof Mapa, valor: string) => {
    const idx = Number(valor);
    setMapa((prev) => ({ ...prev, [campo]: Number.isInteger(idx) ? idx : -1 }));
  };

  const puedeImportar =
    puedeEscribir &&
    !cargandoFiltros &&
    !leyendoArchivo &&
    !importando &&
    resultado !== null &&
    resultado.validos.length > 0;

  const ejecutarImportacion = async () => {
    if (!puedeImportar || !resultado) return;
    setError(null);
    setImportando(true);
    try {
      const origen = archivoNombre.slice(0, 200);
      const limpieza = limpiarIa ? "pendiente" : "no";
      const lotes = dividirEnLotes(resultado.validos, LOTE_INSERCION);
      let procesados = 0;

      for (const lote of lotes) {
        const registros = lote.map((c) => ({
          empresa_id: empresa.id,
          email: c.email,
          nombre: c.nombre.slice(0, 120),
          empresa_nombre: c.empresa.slice(0, 160),
          telefono: c.telefono.slice(0, 40),
          telefono2: c.telefono2.slice(0, 40),
          origen,
          limpieza,
        }));
        const { error: errUpsert } = await sb
          .from("campana_contactos")
          .upsert(registros, { onConflict: "empresa_id,email", ignoreDuplicates: true });
        if (errUpsert) {
          throw new Error(
            `Error tras procesar ${procesados}/${resultado.validos.length} contactos: ${errMsg(errUpsert)}`,
          );
        }
        procesados += lote.length;
        setProgreso(`Importando contactos… ${procesados} / ${resultado.validos.length}`);
      }

      onImportado({
        archivo: archivoNombre,
        procesados,
        bajas: resultado.bajas,
        yaEnviados: resultado.yaEnviados,
        duplicados: resultado.duplicados,
        invalidos: resultado.invalidos.length,
        limpiarIa,
        emailsImportados: resultado.validos.map((c) => normalizarEmail(c.email)),
      });
      onCerrar();
    } catch (e: unknown) {
      setError(errMsg(e));
    } finally {
      setImportando(false);
      setProgreso(null);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={() => { if (!importando) onCerrar(); }}
      title="Importar Excel o CSV"
      size="xl"
      footer={
        <>
          <Button variant="ghost" disabled={importando} onClick={onCerrar}>Cancelar</Button>
          <Button
            variant="primary"
            icon={<Upload className="h-4 w-4" />}
            loading={importando}
            disabled={!puedeImportar}
            onClick={() => void ejecutarImportacion()}
          >
            Importar {resultado ? resultado.validos.length : 0} contactos
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert">
            <ErrorBox message={error} />
          </div>
        )}

        <div className="rounded-2xl border border-dashed border-white/20 bg-white/[0.03] p-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 text-center">
            <FileSpreadsheet className="h-7 w-7 text-orange-300" aria-hidden />
            <span className="text-sm font-semibold">
              {archivoNombre ? archivoNombre : "Selecciona un archivo .xlsx o .csv"}
            </span>
            <span className="text-xs text-muted-foreground">
              Se lee en tu navegador (primera hoja en Excel). Detectamos automáticamente correo, nombre, empresa y teléfonos.
            </span>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => void alElegirArchivo(e)}
              disabled={importando || leyendoArchivo}
              className="sr-only"
            />
            <span className="glass-btn mt-1 text-xs">
              {leyendoArchivo ? "Leyendo archivo…" : archivoNombre ? "Cambiar archivo" : "Elegir archivo"}
            </span>
          </label>
        </div>

        {(cargandoFiltros || leyendoArchivo) && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner className="h-4 w-4" />
            <span>{leyendoArchivo ? "Leyendo filas del archivo…" : "Cargando lista de bajas y ya enviados…"}</span>
          </div>
        )}

        {filas.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">
                Mapa de columnas ({filas.length} filas leídas)
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={cabecera}
                  onChange={(e) => setCabecera(e.target.checked)}
                  className="h-4 w-4 accent-orange-500"
                />
                <span>La primera fila es cabecera</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {([
                ["email", "Correo (obligatorio)"],
                ["nombre", "Nombre"],
                ["empresa", "Empresa"],
                ["telefono", "Teléfono"],
                ["telefono2", "Teléfono 2"],
              ] as const).map(([campo, etiqueta]) => (
                <Field key={campo} label={etiqueta}>
                  <Select value={String(mapa[campo])} onChange={(e) => actualizarMapa(campo, e.target.value)}>
                    <option value="-1">No usar</option>
                    {opcionesColumna.map((o) => (
                      <option key={o.i} value={String(o.i)}>{o.label}</option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>

            {mapa.email < 0 && (
              <div role="alert" className="rounded-2xl border border-orange-400/30 bg-orange-500/10 px-4 py-3 text-sm text-orange-200">
                No se detectó automáticamente la columna de correo. Selecciónala arriba para continuar.
              </div>
            )}

            {resultado && (
              <>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="mb-2 text-sm font-semibold">Resumen previo a la importación</div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={resultado.validos.length > 0 ? "ok" : "warn"}>{resultado.validos.length} válidos</Badge>
                    <Badge tone={resultado.invalidos.length > 0 ? "bad" : "neutral"}>{resultado.invalidos.length} no válidos</Badge>
                    <Badge tone="neutral">{resultado.duplicados} duplicados</Badge>
                    <Badge tone="info">{resultado.yaEnviados} ya enviados</Badge>
                    <Badge tone={resultado.bajas > 0 ? "bad" : "neutral"}>{resultado.bajas} bajas</Badge>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Los correos que ya existan en tu lista de contactos se omiten sin sobrescribir cambios previos.
                  </p>
                  {resultado.invalidos.length > 0 && (
                    <div className="mt-2 text-xs text-red-200/90">
                      Ejemplos no válidos:{" "}
                      {resultado.invalidos
                        .slice(0, 5)
                        .map((x) => `fila ${x.fila} (${x.email || "vacío"})`)
                        .join(", ")}
                      {resultado.invalidos.length > 5 ? ` y ${resultado.invalidos.length - 5} más.` : "."}
                    </div>
                  )}
                </div>

                {resultado.validos.length > 0 && (
                  <div className="overflow-x-auto rounded-2xl border border-white/10 bg-black/20">
                    <table className="glass-table">
                      <thead>
                        <tr>
                          <th>Nombre</th>
                          <th>Empresa</th>
                          <th className="hidden sm:table-cell">Correo</th>
                          <th className="hidden md:table-cell">Teléfono</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resultado.validos.slice(0, 5).map((c) => (
                          <tr key={c.email}>
                            <td className="font-medium">{c.nombre || "—"}</td>
                            <td>{c.empresa || "—"}</td>
                            <td className="hidden text-muted-foreground sm:table-cell">{c.email}</td>
                            <td className="num hidden text-muted-foreground md:table-cell">
                              {[c.telefono, c.telefono2].filter(Boolean).join(" · ") || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {resultado.validos.length > 5 && (
                      <div className="border-t border-white/10 px-4 py-2 text-xs text-muted-foreground">
                        Mostrando 5 de {resultado.validos.length} contactos válidos.
                      </div>
                    )}
                  </div>
                )}

                {mostrarLimpiezaIa && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-sm">
                    <input
                      type="checkbox"
                      checked={limpiarIa}
                      onChange={(e) => setLimpiarIa(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500"
                    />
                    <span>
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Sparkles className="h-3.5 w-3.5 text-orange-300" aria-hidden />
                        Limpiar nombres con IA
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Marca los contactos importados como «limpieza pendiente» para que el trabajador normalice mayúsculas, nombres y empresas (conservando el original).
                      </span>
                    </span>
                  </label>
                )}
              </>
            )}
          </>
        )}

        {progreso && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner className="h-4 w-4" />
            <span>{progreso}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
