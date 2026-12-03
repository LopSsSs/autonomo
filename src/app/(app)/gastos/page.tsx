import { Suspense } from "react";
import { Spinner } from "@/components/glass";
import GastosView from "@/features/gastos/gastos-view";

export const metadata = { title: "Gastos" };

export default function PaginaGastos() {
  // useSearchParams (apertura con ?escanear=1) exige un límite de Suspense.
  return (
    <Suspense fallback={<div className="grid place-items-center py-16"><Spinner className="h-7 w-7" /></div>}>
      <GastosView />
    </Suspense>
  );
}
