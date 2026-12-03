import { VisorDocumento } from "@/features/facturacion/visor-documento";

export const metadata = { title: "Documento" };

export default async function PaginaDocumento({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VisorDocumento key={id} id={id} />;
}
