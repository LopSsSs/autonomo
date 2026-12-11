import { NextResponse } from "next/server";

// Versión publicada ahora mismo. La pantalla abierta compara esta cifra con la suya y, si difiere, ofrece «Actualizar».
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ id: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev" }, { headers: { "Cache-Control": "no-store" } });
}
