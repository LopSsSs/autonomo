"use client";
import * as React from "react";
import { AlertTriangle, Info } from "lucide-react";
import { Badge, Card, type Tone } from "@/components/glass";
import type { ResultadoTipo } from "@/lib/fiscal";
import { cn, num2 } from "@/lib/utils";

/** `12,5` → «12,50 %» */
export const pct = (v: number): string => `${num2(v)} %`;

export const ETIQUETA_RESULTADO: Record<ResultadoTipo, string> = {
  a_ingresar: "A ingresar",
  a_compensar: "A compensar",
  a_devolver: "A devolver",
  cero: "Resultado cero",
};

export const TONO_RESULTADO: Record<ResultadoTipo, Tone> = {
  a_ingresar: "warn",
  a_compensar: "info",
  a_devolver: "ok",
  cero: "neutral",
};

/** Tarjeta con título y, opcionalmente, una acción o insignia a la derecha. */
export function Bloque({ titulo, derecha, children, className }: { titulo?: string; derecha?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("space-y-3", className)}>
      {(titulo || derecha) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {titulo && <h3 className="text-sm font-semibold">{titulo}</h3>}
          {derecha}
        </div>
      )}
      {children}
    </Card>
  );
}

/** Línea «concepto … importe» de un cálculo. */
export function Linea({ etiqueta, valor, fuerte, tono, nota }: { etiqueta: React.ReactNode; valor: React.ReactNode; fuerte?: boolean; tono?: "ok" | "bad" | "acento"; nota?: React.ReactNode }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-1.5", fuerte && "border-t border-white/10 pt-2.5 text-base font-semibold")}>
      <div className="min-w-0">
        <span className={cn("text-sm", !fuerte && "text-muted-foreground")}>{etiqueta}</span>
        {nota && <div className="text-xs text-muted-foreground">{nota}</div>}
      </div>
      <span className={cn("num shrink-0 text-right", tono === "ok" && "text-green-300", tono === "bad" && "text-red-300", tono === "acento" && "texto-acento")}>{valor}</span>
    </div>
  );
}

export function Aviso({ tipo = "info", children }: { tipo?: "info" | "warn" | "bad"; children: React.ReactNode }) {
  const Icono = tipo === "info" ? Info : AlertTriangle;
  return (
    <div
      role={tipo === "info" ? "note" : "alert"}
      className={cn(
        "flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm",
        tipo === "info" && "border-sky-400/25 bg-sky-500/10 text-sky-100",
        tipo === "warn" && "border-orange-400/30 bg-orange-500/10 text-orange-100",
        tipo === "bad" && "border-red-400/30 bg-red-500/10 text-red-100",
      )}
    >
      <Icono className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Barra de progreso accesible (0-100). `marca` dibuja una línea de referencia (p. ej. el 70 %). */
export function Progreso({ valor, marca, etiqueta }: { valor: number; marca?: number; etiqueta: string }) {
  const v = Math.min(100, Math.max(0, valor));
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}>
      <div className="h-full rounded-full bg-[hsl(var(--primary))] transition-[width]" style={{ width: `${v}%` }} />
      {marca !== undefined && <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${marca}%` }} aria-hidden />}
    </div>
  );
}

/** Tabla con scroll horizontal en móvil. */
export function Tabla({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="glass-table">{children}</table>
    </div>
  );
}

export const Th = ({ children, der }: { children?: React.ReactNode; der?: boolean }) => <th className={cn(der && "text-right")}>{children}</th>;
export const Td = ({ children, der, className }: { children?: React.ReactNode; der?: boolean; className?: string }) => (
  <td className={cn(der && "num text-right", className)}>{children}</td>
);

export function Resultado({ tipo }: { tipo: ResultadoTipo }) {
  return <Badge tone={TONO_RESULTADO[tipo]}>{ETIQUETA_RESULTADO[tipo]}</Badge>;
}

/** «hoy», «mañana» o «N días»; negativo = vencido. */
export function textoDias(dias: number): string {
  if (dias < 0) return `venció hace ${-dias} ${dias === -1 ? "día" : "días"}`;
  if (dias === 0) return "vence hoy";
  if (dias === 1) return "vence mañana";
  return `faltan ${dias} días`;
}
