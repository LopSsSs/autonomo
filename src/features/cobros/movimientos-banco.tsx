"use client";
import * as React from "react";
import { Check, Landmark, Undo2 } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, ErrorBox, IconButton, Spinner } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, fechaES } from "@/lib/utils";
import { errMsg } from "@/features/panel/comun";

type Movimiento = {
  id: string;
  cuenta_iban: string | null;
  fecha: string;
  importe: number;
  concepto: string | null;
  referencia: string | null;
  origen: string;
  conciliado: boolean;
};

const PAGINA = 100;

/** Movimientos bancarios importados, con marca manual de «conciliado». */
export function MovimientosBanco({ version, onCambio }: { version: number; onCambio: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [movs, setMovs] = React.useState<Movimiento[] | null>(null);
  const [limite, setLimite] = React.useState(PAGINA);
  const [soloPendientes, setSoloPendientes] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [hayMas, setHayMas] = React.useState(false);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      let q = sb.from("movimientos_banco")
        .select("id,cuenta_iban,fecha,importe,concepto,referencia,origen,conciliado")
        .eq("empresa_id", empresa.id)
        .order("fecha", { ascending: false }).order("id", { ascending: false })
        .limit(limite + 1);
      if (soloPendientes) q = q.eq("conciliado", false);
      const { data, error: e } = await q;
      if (!vivo) return;
      if (e) return setError(errMsg(e));
      const filas = ((data ?? []) as Movimiento[]).map((m) => ({ ...m, importe: Number(m.importe) }));
      setHayMas(filas.length > limite);
      setMovs(filas.slice(0, limite));
      setError(null);
    })();
    return () => { vivo = false; };
  }, [sb, empresa.id, limite, soloPendientes, version]);

  const alternar = async (m: Movimiento) => {
    const { error: e } = await sb.from("movimientos_banco")
      .update({ conciliado: !m.conciliado, conciliado_at: m.conciliado ? null : new Date().toISOString() })
      .eq("id", m.id);
    if (e) return toast.error(errMsg(e));
    toast.ok(m.conciliado ? "Movimiento marcado como pendiente" : "Movimiento marcado como conciliado");
    onCambio();
  };

  return (
    <Card className="!p-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <h2 className="text-base font-semibold">Movimientos del banco</h2>
        <div className="flex gap-2">
          <Chip active={soloPendientes} onClick={() => { setSoloPendientes(true); setLimite(PAGINA); }}>Sin conciliar</Chip>
          <Chip active={!soloPendientes} onClick={() => { setSoloPendientes(false); setLimite(PAGINA); }}>Todos</Chip>
        </div>
      </div>
      <div className="px-4"><ErrorBox message={error} /></div>

      {!movs ? (
        <div className="grid place-items-center py-12"><Spinner className="h-7 w-7" /></div>
      ) : movs.length === 0 ? (
        <EmptyState
          icon={<Landmark className="h-8 w-8" />}
          title={soloPendientes ? "No hay movimientos sin conciliar" : "Aún no has importado movimientos"}
          text={soloPendientes ? undefined : "Sube un extracto CSV o Norma 43 para empezar a conciliar."}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="glass-table">
            <thead>
              <tr><th>Fecha</th><th>Concepto</th><th>Estado</th><th className="text-right">Importe</th><th><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody>
              {movs.map((m) => (
                <tr key={m.id}>
                  <td className="num whitespace-nowrap">{fechaES(m.fecha)}</td>
                  <td className="max-w-[20rem]">
                    <div className="truncate">{m.concepto ?? "—"}</div>
                    {m.referencia && <div className="truncate text-xs text-muted-foreground">Ref. {m.referencia}</div>}
                  </td>
                  <td><Badge tone={m.conciliado ? "ok" : "warn"}>{m.conciliado ? "Conciliado" : "Pendiente"}</Badge></td>
                  <td className={`num text-right ${m.importe < 0 ? "text-red-300" : "text-green-300"}`}>{eur(m.importe)}</td>
                  <td className="text-right">
                    <IconButton label={m.conciliado ? "Marcar como pendiente" : "Marcar como conciliado"} onClick={() => alternar(m)} className="h-9 w-9">
                      {m.conciliado ? <Undo2 className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hayMas && (
        <div className="grid place-items-center p-3">
          <Button variant="ghost" onClick={() => setLimite((n) => n + PAGINA)}>Ver más</Button>
        </div>
      )}
    </Card>
  );
}
