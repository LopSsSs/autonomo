"use client";
import * as React from "react";
import { FileUp, Upload } from "lucide-react";
import { Badge, Button, Card, ErrorBox, Field, Input } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, fechaES } from "@/lib/utils";
import { errMsg } from "@/features/panel/comun";
import { decodificarTexto, huellasUnicas, parseExtracto } from "./parsers";

const MAX_BYTES = 5 * 1024 * 1024;
const LOTE = 500;

/** Importa extractos CSV o Norma 43 a `movimientos_banco`; la huella única evita duplicados al reimportar. */
export function ImportarExtracto({ onImportado }: { onImportado: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [nombre, setNombre] = React.useState<string | null>(null);
  const [texto, setTexto] = React.useState<string | null>(null);
  const [cuenta, setCuenta] = React.useState(empresa.iban ?? "");
  const [importando, setImportando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resultado, setResultado] = React.useState<string | null>(null);
  const entrada = React.useRef<HTMLInputElement>(null);

  const parseado = React.useMemo(() => (texto ? parseExtracto(texto, cuenta) : null), [texto, cuenta]);
  const resumen = React.useMemo(() => {
    const m = parseado?.movimientos ?? [];
    if (m.length === 0) return null;
    const fechas = m.map((x) => x.fecha).sort();
    return {
      ingresos: m.filter((x) => x.importe > 0).reduce((s, x) => s + x.importe, 0),
      cargos: m.filter((x) => x.importe < 0).reduce((s, x) => s + x.importe, 0),
      desde: fechas[0],
      hasta: fechas[fechas.length - 1],
    };
  }, [parseado]);

  const elegir = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setError(null);
    setResultado(null);
    if (f.size > MAX_BYTES) {
      setTexto(null);
      setNombre(null);
      return setError("El archivo supera los 5 MB. Divide el extracto por periodos.");
    }
    try {
      setTexto(decodificarTexto(await f.arrayBuffer()));
      setNombre(f.name);
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const importar = async () => {
    if (!parseado || parseado.movimientos.length === 0) return;
    setImportando(true);
    setError(null);
    try {
      const huellas = await huellasUnicas(parseado.movimientos);
      const filas = parseado.movimientos.map((m, i) => ({
        empresa_id: empresa.id,
        cuenta_iban: m.cuenta_iban,
        fecha: m.fecha,
        importe: m.importe,
        concepto: m.concepto,
        referencia: m.referencia,
        origen: m.origen,
        huella_unica: huellas[i],
      }));
      let nuevos = 0;
      for (let i = 0; i < filas.length; i += LOTE) {
        const { data, error: e } = await sb
          .from("movimientos_banco")
          .upsert(filas.slice(i, i + LOTE), { onConflict: "empresa_id,huella_unica", ignoreDuplicates: true })
          .select("id");
        if (e) throw e;
        nuevos += (data ?? []).length;
      }
      const repetidos = filas.length - nuevos;
      const msg = `${nuevos} movimiento${nuevos === 1 ? "" : "s"} nuevo${nuevos === 1 ? "" : "s"}${repetidos > 0 ? ` · ${repetidos} ya existía${repetidos === 1 ? "" : "n"} (ignorado${repetidos === 1 ? "" : "s"})` : ""}`;
      setResultado(msg);
      toast.ok(msg);
      setTexto(null);
      setNombre(null);
      onImportado();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setImportando(false);
    }
  };

  const esCsv = parseado?.formato === "csv";
  const vista = parseado?.movimientos.slice(0, 8) ?? [];

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Importar extracto bancario</h2>
        <Badge tone="neutral">CSV · Norma 43</Badge>
      </div>
      <p className="mb-3 text-sm text-muted-foreground">
        Sube el extracto que descargas de tu banco. Los movimientos repetidos se detectan solos, así que puedes reimportar sin miedo a duplicar.
      </p>

      <input ref={entrada} type="file" className="sr-only" accept=".csv,.txt,.n43,.q43,.c43,.43,.norma43,text/csv,text/plain" onChange={elegir} aria-label="Elegir archivo de extracto" />
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={<FileUp className="h-4 w-4" />} onClick={() => entrada.current?.click()}>Elegir archivo</Button>
        {nombre && <span className="truncate text-sm text-muted-foreground">{nombre}</span>}
      </div>

      {parseado && (
        <div className="mt-4 grid gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="info">{parseado.formato === "norma43" ? "Norma 43" : "CSV"}</Badge>
            <span><strong className="num">{parseado.movimientos.length}</strong> movimientos</span>
            {resumen && (
              <>
                <span className="text-muted-foreground">·</span>
                <span className="num">{fechaES(resumen.desde)} → {fechaES(resumen.hasta)}</span>
                <span className="text-muted-foreground">·</span>
                <span className="num text-green-300">+{eur(resumen.ingresos)}</span>
                <span className="num text-red-300">{eur(resumen.cargos)}</span>
              </>
            )}
          </div>

          {esCsv && (
            <Field label="IBAN de la cuenta (opcional)" hint="Los CSV no suelen indicar la cuenta. Forma parte de la huella que evita duplicados.">
              <Input value={cuenta} onChange={(e) => setCuenta(e.target.value)} placeholder="ES00 0000 0000 0000 0000 0000" autoComplete="off" />
            </Field>
          )}

          {parseado.avisos.map((a) => (
            <div key={a} className="rounded-2xl border border-yellow-400/30 bg-yellow-500/10 px-4 py-2 text-sm text-yellow-100">{a}</div>
          ))}

          {vista.length > 0 && (
            <div className="overflow-x-auto">
              <table className="glass-table">
                <thead><tr><th>Fecha</th><th>Concepto</th><th>Referencia</th><th className="text-right">Importe</th></tr></thead>
                <tbody>
                  {vista.map((m, i) => (
                    <tr key={`${m.fecha}-${i}`}>
                      <td className="num whitespace-nowrap">{fechaES(m.fecha)}</td>
                      <td className="max-w-[18rem] truncate">{m.concepto ?? "—"}</td>
                      <td className="max-w-[8rem] truncate">{m.referencia ?? "—"}</td>
                      <td className={`num text-right ${m.importe < 0 ? "text-red-300" : "text-green-300"}`}>{eur(m.importe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parseado.movimientos.length > vista.length && (
                <div className="px-2 pt-2 text-xs text-muted-foreground">Mostrando {vista.length} de {parseado.movimientos.length}.</div>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => { setTexto(null); setNombre(null); }}>Descartar</Button>
            <Button variant="primary" icon={<Upload className="h-4 w-4" />} loading={importando} disabled={parseado.movimientos.length === 0} onClick={importar}>
              Importar {parseado.movimientos.length} movimiento{parseado.movimientos.length === 1 ? "" : "s"}
            </Button>
          </div>
        </div>
      )}

      {resultado && !parseado && <div className="mt-3 rounded-2xl border border-green-400/30 bg-green-500/10 px-4 py-2 text-sm text-green-100">{resultado}</div>}
      <div className="mt-3"><ErrorBox message={error} /></div>
    </Card>
  );
}
