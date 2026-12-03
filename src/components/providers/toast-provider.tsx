"use client";
import * as React from "react";
import { CheckCircle2, AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Item = { id: number; tipo: "ok" | "error"; texto: string };
const Ctx = React.createContext<{ ok: (t: string) => void; error: (t: string) => void } | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<Item[]>([]);
  const add = React.useCallback((tipo: Item["tipo"], texto: string) => {
    const id = Date.now() + Math.random();
    setItems((l) => [...l, { id, tipo, texto }]);
    setTimeout(() => setItems((l) => l.filter((i) => i.id !== id)), tipo === "error" ? 7000 : 3500);
  }, []);
  const api = React.useMemo(() => ({ ok: (t: string) => add("ok", t), error: (t: string) => add("error", t) }), [add]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-24 right-4 z-[80] flex w-[min(92vw,380px)] flex-col gap-2 lg:bottom-6">
        {items.map((i) => (
          <div key={i.id} className={cn("glass pointer-events-auto flex items-start gap-3 px-4 py-3 text-sm animate-aparecer", i.tipo === "error" && "!bg-red-500/15")}>
            {i.tipo === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-green-300" /> : <AlertTriangle className="mt-0.5 h-4 w-4 text-red-300" />}
            <span className="flex-1">{i.texto}</span>
            <button aria-label="Cerrar" onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))}>
              <X className="h-4 w-4 opacity-60" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
export function useToast() {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useToast fuera de ToastProvider");
  return c;
}
