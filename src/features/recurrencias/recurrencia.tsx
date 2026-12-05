"use client";
import * as React from "react";
import { Repeat } from "lucide-react";
import { Button, Card, Select } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { fechaES } from "@/lib/utils";
import { ETIQUETA_FRECUENCIA, primeraRepeticion, type Frecuencia } from "./fechas";

type Fila = { id: string; frecuencia: Frecuencia; proxima: string; activa: boolean };

const hoyIso = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD en hora local

function Caja({ enTarjeta, children }: { enTarjeta: boolean; children: React.ReactNode }) {
  const clase = "flex flex-wrap items-center gap-2 text-sm";
  return enTarjeta ? <Card className={`mb-4 ${clase}`}>{children}</Card> : <div className={clase}>{children}</div>;
}

/**
 * Programa la repetición de una factura (se genera como BORRADOR) o de un gasto (se genera SIN VALIDAR).
 * Si la migración 0019 aún no está aplicada no muestra nada.
 */
export function Recurrencia({ tipo, id, fechaBase, enTarjeta = false }: { tipo: "factura" | "gasto"; id: string; fechaBase: string | null; enTarjeta?: boolean }) {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const escribir = usePuedeEscribir();
  const [fila, setFila] = React.useState<Fila | null>(null);
  const [disponible, setDisponible] = React.useState(false);
  const [frecuencia, setFrecuencia] = React.useState<Frecuencia>("mensual");
  const [ocupado, setOcupado] = React.useState<"pausa" | "quitar" | "crear" | null>(null);
  const [confirmarQuitar, setConfirmarQuitar] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const col = tipo === "factura" ? "documento_id" : "gasto_id";

  const cargar = React.useCallback(async () => {
    const { data, error: e } = await sb.from("recurrencias").select("id,frecuencia,proxima,activa").eq(col, id).maybeSingle();
    if (e) { setDisponible(false); return; } // tabla inexistente (0019 sin aplicar) u otro error: no se ofrece
    setDisponible(true);
    setFila((data as Fila | null) ?? null);
  }, [sb, col, id]);
  React.useEffect(() => { void cargar(); }, [cargar]);

  if (!disponible) return null;

  const accion = async (cual: "pausa" | "quitar" | "crear", f: () => PromiseLike<{ error: { message: string } | null }>) => {
    setOcupado(cual);
    setError(null);
    const { error: e } = await f();
    setOcupado(null);
    setConfirmarQuitar(false);
    if (e) setError("No se pudo guardar la repetición. Inténtalo de nuevo.");
    else await cargar();
  };

  const que = tipo === "factura" ? "un borrador de esta factura (tú decides cuándo emitirlo)" : "una copia de este gasto sin validar";

  if (fila) {
    return (
      <Caja enTarjeta={enTarjeta}>
        <Repeat className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span>
          {fila.activa ? <>Se repite {ETIQUETA_FRECUENCIA[fila.frecuencia]} · próxima: <strong className="num">{fechaES(fila.proxima)}</strong></> : "Repetición en pausa"}
        </span>
        {escribir && (
          <>
            <Button loading={ocupado === "pausa"} disabled={ocupado !== null} onClick={() => accion("pausa", () => sb.from("recurrencias").update({ activa: !fila.activa }).eq("id", fila.id))}>
              {fila.activa ? "Pausar" : "Reanudar"}
            </Button>
            {confirmarQuitar ? (
              <>
                <span>¿Dejar de repetir? (lo ya generado se conserva)</span>
                <Button variant="danger" loading={ocupado === "quitar"} disabled={ocupado !== null} onClick={() => accion("quitar", () => sb.from("recurrencias").delete().eq("id", fila.id))}>
                  Sí, quitar
                </Button>
                <Button variant="ghost" disabled={ocupado !== null} onClick={() => setConfirmarQuitar(false)}>Cancelar</Button>
              </>
            ) : (
              <Button variant="ghost" disabled={ocupado !== null} onClick={() => setConfirmarQuitar(true)}>Quitar</Button>
            )}
          </>
        )}
        {error && <span role="alert" className="text-xs text-red-400">{error}</span>}
      </Caja>
    );
  }
  if (!escribir || !fechaBase) return null;
  return (
    <Caja enTarjeta={enTarjeta}>
      <Repeat className="h-4 w-4 text-muted-foreground" aria-hidden />
      <span>Repetir</span>
      <Select className="w-auto" value={frecuencia} onChange={(e) => setFrecuencia(e.target.value as Frecuencia)} aria-label="Frecuencia de repetición">
        <option value="mensual">cada mes</option>
        <option value="trimestral">cada trimestre</option>
        <option value="anual">cada año</option>
      </Select>
      <Button
        loading={ocupado === "crear"}
        disabled={ocupado !== null}
        onClick={() => {
          const proxima = primeraRepeticion(fechaBase, frecuencia, hoyIso());
          return accion("crear", () =>
            sb.from("recurrencias").insert({ empresa_id: empresa.id, tipo, [col]: id, frecuencia, proxima, dia: Number(fechaBase.slice(8, 10)) }),
          );
        }}
      >
        Programar
      </Button>
      <span className="basis-full text-xs text-muted-foreground">En cada repetición se creará {que}.</span>
      {error && <span role="alert" className="text-xs text-red-400">{error}</span>}
    </Caja>
  );
}
