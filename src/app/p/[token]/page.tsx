import { FirmaPublica } from "@/features/facturacion/firma-publica";

export const metadata = { title: "Presupuesto", robots: { index: false, follow: false } };

/** Página pública (sin sesión) de revisión y firma de un presupuesto. */
export default async function PaginaPresupuestoPublico({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <FirmaPublica token={token} />;
}
