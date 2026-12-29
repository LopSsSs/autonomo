import { FichaObra } from "@/features/piscinas/ficha-obra";

export const metadata = { title: "Obra de piscina" };

export default async function PaginaObra({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FichaObra id={id} />;
}
