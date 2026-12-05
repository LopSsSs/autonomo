import * as React from "react";
import { Spinner } from "@/components/glass";
import { CampanasView } from "@/features/campanas/campanas-view";

export const metadata = { title: "Campañas" };

export default function PaginaCampanas() {
  return (
    <React.Suspense fallback={<div className="grid place-items-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <CampanasView />
    </React.Suspense>
  );
}
