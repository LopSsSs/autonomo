import * as React from "react";
import { Spinner } from "@/components/glass";
import { ProyectosView } from "@/features/proyectos/proyectos-view";

export const metadata = { title: "Proyectos" };

export default function PaginaProyectos() {
  // useSearchParams (filtro ?proyecto=<id>) exige un límite de Suspense.
  return (
    <React.Suspense fallback={<div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <ProyectosView />
    </React.Suspense>
  );
}
