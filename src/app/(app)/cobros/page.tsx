import * as React from "react";
import { Spinner } from "@/components/glass";
import { CobrosView } from "@/features/cobros/cobros-view";

export const metadata = { title: "Cobros" };

export default function PaginaCobros() {
  return (
    <React.Suspense fallback={<div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <CobrosView />
    </React.Suspense>
  );
}