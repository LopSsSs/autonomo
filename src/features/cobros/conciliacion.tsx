"use client";
import * as React from "react";
import { Check, Link2, Sparkles, X } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorBox } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, fechaES, r2 } from "@/lib/utils";
import { errMsg } from "@/features/panel/comun";

type Fila = { movimiento_id: string; documento_id: string | null; gasto_id: string | null; score: number; motivo: string };
type Mov = { id: string; fecha: string; importe: number; concepto: string | null };
type Doc = { id: string; numero_completo: string | null; receptor_nombre: string | null; pendiente: number; total: number };
type Gasto = { id: string; proveedor_nombre: string | null; numero_factura: string | null; fecha: string; total: number; concepto: string | null };

type Sugerencia = {
  clave: string;
  score: number;
  motivo: string;
  mov: Mov;
  doc: Doc | null;
  gasto: Gasto | null;
};

const POR_LOTE = 80;
async function porLotes<T>(ids: string[], pedir: (lote: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const salida: T[] = [];
  for (let i = 0; i < ids.length; i += POR_LOTE) {
    const { data, error } = await pedir(ids.slice(i, i + POR_LOTE));
    if (error) throw new Error(error.message);
    salida.push(...(data ?? []));
  }
  return salida;
}

function tonoScore(s: number) {
  return s >= 80 ? "ok" : s >= 60 ? "info" : "warn";
}

/** Sugerencias de conciliación (rpc `sugerir_conciliacion`): aceptar en un clic crea el cobro vinculado o marca el movimiento. */
export function Conciliacion({ version, onCambio }: { version: number; onCambio: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const claveStorage = `lops:conciliacion-descartes:${empresa.id}`;
  const [sugs, setSugs] = React.useState<Sugerencia[] | null>(null);
  const [buscando, setBuscando] = React.useState(false);
  const [aceptando, setAceptando] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const descartadas = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    try {
      const guardado = window.localStorage.getItem(claveStorage);
      descartadas.current = new Set(guardado ? (JSON.parse(guardado) as string[]) : []);
    } catch {
      descartadas.current = new Set();
    }
  }, [claveStorage]);

  const buscar = React.useCallback(async () => {
    setBuscando(true);
    setError(null);
    try {
      const { data, error: e } = await sb.rpc("sugerir_conciliacion", { p_empresa: empresa.id, p_dias: 20 });
      if (e) throw e;
      const filas = ((data ?? []) as Fila[]).map((f) => ({ ...f, score: Number(f.score) }));
      const movIds = [...new Set(filas.map((f) => f.movimiento_id))];
      const docIds = [...new Set(filas.map((f) => f.documento_id).filter((x): x is string => !!x))];
      const gastoIds = [...new Set(filas.map((f) => f.gasto_id).filter((x): x is string => !!x))];
      const [movs, docs, gastos] = await Promise.all([
        porLotes<Mov>(movIds, (l) => sb.from("movimientos_banco").select("id,fecha,importe,concepto").in("id", l)),
        porLotes<Doc>(docIds, (l) => sb.from("v_cobros_pendientes").select("id,numero_completo,receptor_nombre,pendiente,total").in("id", l)),
        porLotes<Gasto>(gastoIds, (l) => sb.from("gastos").select("id,proveedor_nombre,numero_factura,fecha,total,concepto").in("id", l)),
      ]);
      const mm = new Map(movs.map((m) => [m.id, { ...m, importe: Number(m.importe) }]));
      const dd = new Map(docs.map((d) => [d.id, { ...d, pendiente: Number(d.pendiente), total: Number(d.total) }]));
      const gg = new Map(gastos.map((g) => [g.id, { ...g, total: Number(g.total) }]));
      const lista: Sugerencia[] = [];
      for (const f of filas) {
        const mov = mm.get(f.movimiento_id);
        const doc = f.documento_id ? dd.get(f.documento_id) ?? null : null;
        const gasto = f.gasto_id ? gg.get(f.gasto_id) ?? null : null;
        if (!mov || (!doc && !gasto)) continue;
        const clave = `${f.movimiento_id}:${f.documento_id ?? f.gasto_id}`;
        if (descartadas.current.has(clave)) continue;
        lista.push({ clave, score: f.score, motivo: f.motivo, mov, doc, gasto });
      }
      lista.sort((a, b) => b.score - a.score || b.mov.fecha.localeCompare(a.mov.fecha));
      setSugs(lista);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBuscando(false);
    }
  }, [sb, empresa.id]);

  // Si cambian los datos (importación, cobro registrado) y ya había una búsqueda, se refresca.
  const primera = React.useRef(true);
  React.useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    if (sugs !== null) void buscar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const descartar = (s: Sugerencia) => {
    descartadas.current.add(s.clave);
    try { window.localStorage.setItem(claveStorage, JSON.stringify([...descartadas.current])); } catch { /* almacenamiento no disponible */ }
    setSugs((l) => (l ?? []).filter((x) => x.clave !== s.clave));
  };

  const aceptar = async (s: Sugerencia) => {
    setAceptando(s.clave);
    setError(null);
    try {
      if (s.doc) {
        const importe = r2(Math.min(s.mov.importe, s.doc.pendiente));
        const { error: e1 } = await sb.from("pagos").insert({
          empresa_id: empresa.id,
          documento_id: s.doc.id,
          importe,
          fecha: s.mov.fecha,
          medio: "transferencia",
          movimiento_banco_id: s.mov.id,
          notas: "Conciliado con el extracto bancario",
        });
        if (e1) throw e1;
      }
      const { error: e2 } = await sb.from("movimientos_banco").update({ conciliado: true, conciliado_at: new Date().toISOString() }).eq("id", s.mov.id);
      if (e2) throw new Error(s.doc ? `El cobro se registró, pero no se pudo marcar el movimiento como conciliado: ${errMsg(e2)}` : errMsg(e2));
      toast.ok(s.doc ? `Cobro de ${s.doc.numero_completo ?? "la factura"} registrado y conciliado` : "Movimiento conciliado con el gasto");
      onCambio();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setAceptando(null);
    }
  };

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Conciliación</h2>
          <p className="text-sm text-muted-foreground">Empareja movimientos con facturas pendientes y gastos por importe, fecha y concepto.</p>
        </div>
        <Button variant="primary" icon={<Sparkles className="h-4 w-4" />} loading={buscando} onClick={buscar}>
          {sugs === null ? "Buscar coincidencias" : "Volver a buscar"}
        </Button>
      </div>
      <ErrorBox message={error} />

      {sugs !== null && sugs.length === 0 && (
        <EmptyState icon={<Link2 className="h-8 w-8" />} title="Sin coincidencias" text="No hay movimientos sin conciliar que coincidan con facturas pendientes o gastos." />
      )}

      {sugs && sugs.length > 0 && (
        <ul className="mt-3 grid gap-3">
          {sugs.map((s) => (
            <li key={s.clave} className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">Movimiento · {fechaES(s.mov.fecha)}</div>
                  <div className="truncate text-sm">{s.mov.concepto ?? "Sin concepto"}</div>
                  <div className={`num font-semibold ${s.mov.importe < 0 ? "text-red-300" : "text-green-300"}`}>{eur(s.mov.importe)}</div>
                </div>
                <Link2 aria-hidden className="hidden h-4 w-4 text-muted-foreground sm:block" />
                <div className="min-w-0">
                  {s.doc ? (
                    <>
                      <div className="text-xs text-muted-foreground">Factura pendiente</div>
                      <div className="truncate text-sm"><span className="num texto-acento">{s.doc.numero_completo}</span> · {s.doc.receptor_nombre ?? "Sin cliente"}</div>
                      <div className="num font-semibold">{eur(s.doc.pendiente)}</div>
                    </>
                  ) : s.gasto ? (
                    <>
                      <div className="text-xs text-muted-foreground">Gasto · {fechaES(s.gasto.fecha)}</div>
                      <div className="truncate text-sm">{s.gasto.proveedor_nombre ?? s.gasto.concepto ?? "Gasto"}{s.gasto.numero_factura ? ` · ${s.gasto.numero_factura}` : ""}</div>
                      <div className="num font-semibold">{eur(s.gasto.total)}</div>
                    </>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={tonoScore(s.score)}>Coincidencia {s.score} %</Badge>
                  <span className="text-xs text-muted-foreground">{s.motivo}</span>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" icon={<X className="h-4 w-4" />} onClick={() => descartar(s)} disabled={aceptando !== null}>Descartar</Button>
                  <Button variant="primary" icon={<Check className="h-4 w-4" />} loading={aceptando === s.clave} disabled={aceptando !== null && aceptando !== s.clave} onClick={() => aceptar(s)}>
                    {s.doc ? "Aceptar y registrar cobro" : "Aceptar"}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
