import { ClienteDetalle } from "@/features/clientes/cliente-detalle";

export const metadata = { title: "Cliente" };

export default async function PaginaCliente({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClienteDetalle id={id} />;
}