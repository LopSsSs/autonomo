import * as React from "react";
import { Spinner } from "@/components/glass";
import { ListadoDocumentos } from "@/features/facturacion/listado-documentos";

export const metadata = { title: "Facturación" };

export default function PaginaFacturacion() {
  return (
    <React.Suspense fallback={<div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <ListadoDocumentos />
    </React.Suspense>
  );
}
