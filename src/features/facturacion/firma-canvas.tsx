"use client";
import * as React from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/glass";

/** Lienzo de firma manuscrita (ratón, táctil y lápiz). Devuelve un PNG en dataURL o `null` si está vacío. */
export function FirmaCanvas({ onCambio, alto = 180 }: { onCambio: (png: string | null) => void; alto?: number }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const dibujando = React.useRef(false);
  const hayTrazo = React.useRef(false);
  const [vacio, setVacio] = React.useState(true);

  const preparar = React.useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const ancho = Math.max(200, c.parentElement?.clientWidth ?? 320);
    c.width = Math.floor(ancho * dpr);
    c.height = Math.floor(alto * dpr);
    c.style.width = `${ancho}px`;
    c.style.height = `${alto}px`;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, ancho, alto);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111111";
    hayTrazo.current = false;
  }, [alto]);

  React.useEffect(() => {
    preparar();
  }, [preparar]);

  const punto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const empezar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujando.current = true;
    const { x, y } = punto(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1); // un toque deja un punto
    ctx.stroke();
    hayTrazo.current = true;
  };
  const mover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current) return;
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    const { x, y } = punto(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const terminar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current) return;
    dibujando.current = false;
    if (hayTrazo.current) {
      setVacio(false);
      onCambio(e.currentTarget.toDataURL("image/png"));
    }
  };
  const borrar = () => {
    preparar();
    setVacio(true);
    onCambio(null);
  };

  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-white/20 bg-white">
        <canvas
          ref={ref}
          role="img"
          aria-label="Zona de firma manuscrita: dibuja tu firma con el dedo o el ratón"
          style={{ touchAction: "none", display: "block" }}
          onPointerDown={empezar}
          onPointerMove={mover}
          onPointerUp={terminar}
          onPointerCancel={terminar}
        />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{vacio ? "Dibuja tu firma en el recuadro" : "Firma registrada"}</span>
        <Button variant="ghost" icon={<Eraser className="h-4 w-4" />} onClick={borrar} disabled={vacio}>
          Borrar firma
        </Button>
      </div>
    </div>
  );
}
