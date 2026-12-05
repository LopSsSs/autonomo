"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { Input } from "@/components/glass";
import { cn } from "@/lib/utils";

export type Opcion = { id: string; etiqueta: string; detalle?: string };

/** Campo de texto con lista de sugerencias (combobox accesible, sin dependencias). */
export function Autocompletar({
  valor, onCambio, opciones, onElegir, placeholder, disabled, ariaLabel, maxResultados = 7, minCaracteres = 0, id,
}: {
  valor: string;
  onCambio: (v: string) => void;
  opciones: Opcion[];
  onElegir: (o: Opcion) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  maxResultados?: number;
  minCaracteres?: number;
  id?: string;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const [activo, setActivo] = React.useState(0);
  const caja = React.useRef<HTMLDivElement>(null);
  const lista = React.useRef<HTMLUListElement>(null);
  const idLista = React.useId();
  // La lista se pinta en <body> (las tarjetas de cristal y la barra inferior fija la tapaban).
  const [pos, setPos] = React.useState<React.CSSProperties | null>(null);

  const filtradas = React.useMemo(() => {
    const q = valor.trim().toLowerCase();
    if (q.length < minCaracteres) return [];
    const lista = q ? opciones.filter((o) => `${o.etiqueta} ${o.detalle ?? ""}`.toLowerCase().includes(q)) : opciones;
    return lista.slice(0, maxResultados);
  }, [valor, opciones, maxResultados, minCaracteres]);

  React.useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (caja.current?.contains(t) || lista.current?.contains(t)) return;
      setAbierto(false);
    };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);

  const visible = abierto && filtradas.length > 0;
  React.useLayoutEffect(() => {
    if (!visible) return;
    const colocar = () => {
      const r = caja.current?.getBoundingClientRect();
      if (!r) return;
      const barraInferior = window.matchMedia("(max-width: 1023px)").matches ? 96 : 12;
      const abajo = window.innerHeight - r.bottom - barraInferior;
      const arriba = r.top - 12;
      const haciaArriba = abajo < 200 && arriba > abajo;
      const alto = Math.max(120, Math.min(256, haciaArriba ? arriba : abajo));
      setPos({
        position: "fixed", left: r.left, width: r.width, maxHeight: alto, zIndex: 70,
        ...(haciaArriba ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    };
    colocar();
    window.addEventListener("resize", colocar);
    window.addEventListener("scroll", colocar, true);
    return () => {
      window.removeEventListener("resize", colocar);
      window.removeEventListener("scroll", colocar, true);
    };
  }, [visible]);

  const elegir = (o: Opcion) => {
    onElegir(o);
    setAbierto(false);
  };

  return (
    <div ref={caja} className="relative">
      <Input
        id={id}
        value={valor}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={abierto && filtradas.length > 0}
        aria-controls={idLista}
        aria-autocomplete="list"
        autoComplete="off"
        onChange={(e) => {
          onCambio(e.target.value);
          setAbierto(true);
          setActivo(0);
        }}
        onFocus={() => setAbierto(true)}
        onKeyDown={(e) => {
          if (!abierto || filtradas.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActivo((a) => Math.min(a + 1, filtradas.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActivo((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            elegir(filtradas[activo] ?? filtradas[0]);
          } else if (e.key === "Escape") {
            setAbierto(false);
          }
        }}
      />
      {visible && pos && createPortal(
        <ul ref={lista} id={idLista} role="listbox" style={pos} className="glass-menu overflow-y-auto p-1">
          {filtradas.map((o, i) => (
            <li key={o.id} role="option" aria-selected={i === activo}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(o)}
                className={cn("flex w-full items-baseline justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-white/10 focus-visible:bg-white/10", i === activo && "bg-white/10")}
              >
                <span className="truncate">{o.etiqueta}</span>
                {o.detalle && <span className="num shrink-0 text-xs text-muted-foreground">{o.detalle}</span>}
              </button>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}
