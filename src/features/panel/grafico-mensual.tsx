"use client";
import * as React from "react";
import { eur } from "@/lib/utils";
import { MESES_CORTOS } from "./calculos";

/** Barras agrupadas ingresos vs gastos por mes, en CSS (sin librerías). Altura relativa al máximo del año. */
export function GraficoMensual({ ingresos, gastos, mesActual }: { ingresos: number[]; gastos: number[]; mesActual: number }) {
  const max = Math.max(1, ...ingresos.map((v) => Math.max(v, 0)), ...gastos.map((v) => Math.max(v, 0)));
  const hay = ingresos.some((v) => v !== 0) || gastos.some((v) => v !== 0);
  const resumen = MESES_CORTOS.map((m, i) => `${m}: ingresos ${eur(ingresos[i])}, gastos ${eur(gastos[i])}`).join("; ");
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: "linear-gradient(180deg,#FDBA74,#F97316)" }} />Ingresos (base)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-white/55" />Gastos deducibles</span>
      </div>
      <div role="img" aria-label={`Gráfico mensual. ${resumen}`} className="relative">
        <div className="flex h-44 items-end gap-1 sm:gap-2">
          {MESES_CORTOS.map((m, i) => {
            const hi = Math.max(ingresos[i], 0) / max;
            const hg = Math.max(gastos[i], 0) / max;
            return (
              <div key={m} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${m}: ingresos ${eur(ingresos[i])} · gastos ${eur(gastos[i])}`}>
                <div className="flex flex-1 items-end justify-center gap-[3px]">
                  <div
                    className="w-full max-w-[14px] rounded-t-md"
                    style={{ height: `${Math.max(hi * 100, ingresos[i] > 0 ? 3 : 0)}%`, background: "linear-gradient(180deg,#FDBA74,#F97316)", boxShadow: hi > 0 ? "0 0 12px -2px rgba(249,115,22,.45)" : undefined }}
                  />
                  <div className="w-full max-w-[14px] rounded-t-md bg-white/45" style={{ height: `${Math.max(hg * 100, gastos[i] > 0 ? 3 : 0)}%` }} />
                </div>
                <div className={`mt-1.5 text-center text-[10px] uppercase tracking-wide ${i === mesActual ? "texto-acento font-bold" : "text-muted-foreground"}`}>{m}</div>
              </div>
            );
          })}
        </div>
        {!hay && <div className="pointer-events-none absolute inset-0 grid place-items-center pb-6 text-sm text-muted-foreground">Aún no hay movimientos este año</div>}
      </div>
    </div>
  );
}
