"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

/* ============ Botones ============ */
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "glass" | "primary" | "ghost" | "danger";
  loading?: boolean;
  icon?: React.ReactNode;
};
export const Button = React.forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "glass", loading, icon, className, children, disabled, type = "button", ...p },
  ref,
) {
  const cls =
    variant === "primary" ? "glass-btn-primary" : variant === "ghost" ? "glass-btn-ghost" : variant === "danger" ? "glass-btn glass-btn-danger" : "glass-btn";
  return (
    <button ref={ref} type={type} className={cn(cls, className)} disabled={disabled || loading} {...p}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export const IconButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }>(function IconButton(
  { label, className, children, type = "button", ...p },
  ref,
) {
  return (
    <button ref={ref} type={type} aria-label={label} title={label} className={cn("glass-icon-btn", className)} {...p}>
      {children}
    </button>
  );
});

/* ============ Campos ============ */
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn("glass-input", className)} {...p} />;
});
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return (
    <select ref={ref} className={cn("glass-input", className)} {...p}>
      {children}
    </select>
  );
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn("glass-input min-h-[88px] resize-y", className)} {...p} />;
});
export function Field({ label, hint, error, children, className }: { label?: string; hint?: string; error?: string | null; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      {label && <span className="glass-label">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block px-1 text-xs text-muted-foreground">{hint}</span>}
      {error && <span className="mt-1 block px-1 text-xs text-red-300">{error}</span>}
    </label>
  );
}

/* ============ Superficies ============ */
/** Haz láser decorativo que recorre el borde (estilos en globals.css, sección HAZ LÁSER). No recibe clics. */
export function HazLaser() {
  return (
    <span className="laser" aria-hidden="true">
      <span className="laser-capa laser-capa--interior"><span className="laser-giro" /></span>
      <span className="laser-capa laser-capa--canto"><span className="laser-giro" /></span>
      <span className="laser-capa laser-capa--estela"><span className="laser-giro" /></span>
      <span className="laser-capa laser-capa--nucleo"><span className="laser-giro" /></span>
    </span>
  );
}
export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("glass-card", className)} {...p}>
      <HazLaser />
      {children}
    </div>
  );
}
export function Panel({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("glass-xl", className)} {...p}>
      <HazLaser />
      {children}
    </div>
  );
}

export function Modal({
  open, onClose, title, children, footer, size = "md", desplegable = false,
}: {
  open: boolean; onClose: () => void; title?: string; children: React.ReactNode; footer?: React.ReactNode; size?: "sm" | "md" | "lg" | "xl";
  /** Pestaña que se despliega desde arriba, con la X de cerrar en naranja (para abrir el detalle de un elemento de una lista). */
  desplegable?: boolean;
}) {
  React.useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  const [montado, setMontado] = React.useState(false);
  React.useEffect(() => setMontado(true), []);
  if (!open || !montado) return null;
  const w = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  // Se pinta en <body>: dentro de una tarjeta de cristal (backdrop-filter) quedaría atrapado en ella.
  return createPortal(
    <div className="glass-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn("glass-sheet w-full max-h-[calc(100dvh-7rem)] overflow-y-auto", desplegable ? "animate-desplegar" : "animate-aparecer", w)}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-lg font-semibold">{title}</h2>
          <IconButton
            label="Cerrar"
            onClick={onClose}
            className={cn("h-9 w-9 shrink-0", desplegable && "!text-orange-400 ring-1 ring-orange-400/60 hover:!bg-orange-500/20")}
          >
            <X className={cn("h-4 w-4", desplegable && "stroke-[2.75]")} />
          </IconButton>
        </div>
        {children}
        {footer && <div className="mt-5 flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ============ Indicadores ============ */
export type Tone = "ok" | "warn" | "bad" | "info" | "neutral";
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("glass-badge", className)} data-tone={tone}>
      {children}
    </span>
  );
}
export function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="glass-chip" data-active={active ? "true" : "false"} onClick={onClick}>
      {children}
    </button>
  );
}
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <Chip key={i.id} active={i.id === value} onClick={() => onChange(i.id)}>
          {i.label}
          {typeof i.count === "number" && <span className="opacity-70">{i.count}</span>}
        </Chip>
      ))}
    </div>
  );
}
export function Stat({ label, value, hint, tone, icon }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "acento" | "bad" | "ok"; icon?: React.ReactNode }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && <span className="text-muted-foreground">{icon}</span>}
      </div>
      <div className={cn("num mt-1 text-2xl font-semibold tracking-tight", tone === "acento" && "texto-acento", tone === "bad" && "text-red-300", tone === "ok" && "text-green-300")}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-muted-foreground", className)} />;
}
export function EmptyState({ title, text, action, icon }: { title: string; text?: string; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="grid place-items-center gap-2 px-4 py-12 text-center">
      {icon && <div className="text-muted-foreground">{icon}</div>}
      <div className="text-base font-semibold">{title}</div>
      {text && <p className="max-w-sm text-sm text-muted-foreground">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function ErrorBox({ message }: { message?: string | null }) {
  if (!message) return null;
  return <div className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{message}</div>;
}
