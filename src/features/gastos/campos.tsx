"use client";
import * as React from "react";
import { Input } from "@/components/glass";

const aTexto = (v: number) => (v === 0 ? "" : String(v).replace(".", ","));
const aNumero = (t: string) => {
  const n = Number(t.trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

type PropsNum = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number;
  onChange: (n: number) => void;
};

/** Campo numérico que acepta coma o punto decimal y no pelea con el cursor mientras se escribe ("12," sigue siendo "12,"). */
export function NumInput({ value, onChange, ...p }: PropsNum) {
  const [texto, setTexto] = React.useState(() => aTexto(value));
  React.useEffect(() => {
    // Solo se reescribe el texto si el valor cambió desde fuera (p. ej. cuota recalculada).
    setTexto((t) => (aNumero(t) === value ? t : aTexto(value)));
  }, [value]);
  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      placeholder="0,00"
      value={texto}
      onChange={(e) => {
        setTexto(e.target.value);
        onChange(aNumero(e.target.value));
      }}
      {...p}
    />
  );
}

export function Casilla({
  checked, onChange, children, disabled,
}: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}
