import * as React from "react";
import { Spinner } from "@/components/glass";
import { CotizadorView } from "@/features/presupuestos/cotizador-view";

export default function PresupuestosPage() {
  return (
    <React.Suspense
      fallback={
        <div className="grid place-items-center py-20">
          <Spinner className="h-8 w-8" />
        </div>
      }
    >
      <CotizadorView />
    </React.Suspense>
  );
}
