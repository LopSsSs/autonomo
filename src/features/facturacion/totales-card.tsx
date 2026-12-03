"use client";
import * as React from "react";
import { Card } from "@/components/glass";
import { cn, eur, num2 } from "@/lib/utils";
import type { Totales } from "./calculo";

/** Resumen de importes con desglose por tipo de IVA, recargo, retención y total. */
export function TotalesCard({ totales, titulo = "Totales", nota }: { totales: Totales; titulo?: string; nota?: React.ReactNode }) {
  const hayRecargo = totales.recargo !== 0;
  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{titulo}</h3>
        {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
      </div>

      {totales.desglose.length > 0 && (
        <div className="overflow-x-auto">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th className="text-right">Base</th>
                <th className="text-right">Cuota</th>
                {hayRecargo && <th className="text-right">Recargo</th>}
              </tr>
            </thead>
            <tbody>
              {totales.desglose.map((d) => (
                <tr key={d.clave}>
                  <td>
                    {d.etiqueta}
                    {d.recargoPct ? <span className="text-xs text-muted-foreground"> · RE {num2(d.recargoPct)} %</span> : null}
                  </td>
                  <td className="num text-right">{eur(d.base)}</td>
                  <td className="num text-right">{eur(d.cuota)}</td>
                  {hayRecargo && <td className="num text-right">{d.recargo ? eur(d.recargo) : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-1 text-sm">
        <Fila etiqueta="Base imponible" valor={eur(totales.base)} />
        <Fila etiqueta="IVA" valor={eur(totales.iva)} />
        {hayRecargo && <Fila etiqueta="Recargo de equivalencia" valor={eur(totales.recargo)} />}
        {totales.retencion !== 0 && <Fila etiqueta="Retención IRPF" valor={`-${eur(totales.retencion)}`} tono="retencion" />}
      </div>
      <hr className="glass-divider" />
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold">Total</span>
        <span className="num texto-acento text-2xl font-semibold">{eur(totales.total)}</span>
      </div>
    </Card>
  );
}

function Fila({ etiqueta, valor, tono }: { etiqueta: string; valor: string; tono?: "retencion" }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{etiqueta}</span>
      <span className={cn("num", tono === "retencion" && "text-orange-200")}>{valor}</span>
    </div>
  );
}
