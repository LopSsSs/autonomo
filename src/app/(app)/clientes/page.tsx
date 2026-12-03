import * as React from "react";
import { Spinner } from "@/components/glass";
import { ClientesView } from "@/features/clientes/clientes-view";

export const metadata = { title: "Clientes" };

export default function PaginaClientes() {
  return (
    <React.Suspense fallback={<div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <ClientesView />
    </React.Suspense>
  );
}