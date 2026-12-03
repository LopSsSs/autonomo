import * as React from "react";
import { Spinner } from "@/components/glass";
import { AjustesView } from "@/features/ajustes/ajustes-view";

export const metadata = { title: "Ajustes" };

export default function PaginaAjustes() {
  return (
    <React.Suspense fallback={<div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <AjustesView />
    </React.Suspense>
  );
}