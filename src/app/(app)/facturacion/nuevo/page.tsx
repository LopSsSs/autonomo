import { EditorDocumento } from "@/features/facturacion/editor-documento";
import { TIPOS_DOC, type TipoDoc } from "@/features/facturacion/tipos";

export const metadata = { title: "Nuevo documento" };

type Busqueda = { tipo?: string; desde?: string; cliente?: string };

/** `?tipo=` presupuesto|albaran|factura|rectificativa · `?desde=<id>` copia/rectifica · `?cliente=<id>` cliente inicial. */
export default async function PaginaNuevoDocumento({ searchParams }: { searchParams: Promise<Busqueda> }) {
  const { tipo, desde, cliente } = await searchParams;
  const t: TipoDoc = TIPOS_DOC.includes(tipo as TipoDoc) ? (tipo as TipoDoc) : "factura";
  // `key` reinicia el formulario si se navega entre distintos orígenes sin desmontar la página.
  return <EditorDocumento key={`${t}-${desde ?? ""}-${cliente ?? ""}`} tipoNuevo={t} desde={desde ?? null} clienteInicial={cliente ?? null} />;
}
