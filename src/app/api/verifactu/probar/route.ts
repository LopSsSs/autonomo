import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { descifrarMaterial } from "@/lib/verifactu/cert";
import { leerRespuesta, valor } from "@/lib/verifactu/respuesta";
import { rpcTrabajador, tokenTrabajador, UUID } from "@/lib/verifactu/servidor";
import { ENDPOINTS, transporteHttps, type Entorno } from "@/lib/verifactu/soap";
import { sobreSoap, xmlConsulta } from "@/lib/verifactu/xml";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Prueba de conexión con la AEAT: consulta (solo lectura) de los registros del mes actual con el certificado
 * de la empresa, en el entorno configurado. No envía ni modifica ningún registro.
 */
export async function POST(req: NextRequest) {
  const { empresa_id } = (await req.json().catch(() => ({}))) as { empresa_id?: string };
  if (!empresa_id || !UUID.test(empresa_id)) return NextResponse.json({ error: "Empresa no válida" }, { status: 400 });
  const sb = await createClient();
  const { data: emp } = await sb.from("empresas").select("id,nif,razon_social,sif_entorno").eq("id", empresa_id).maybeSingle();
  if (!emp) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const entorno = (emp.sif_entorno === "pruebas" ? "pruebas" : "produccion") as Entorno;
  try {
    const { data, error } = await rpcTrabajador()("vf_certificado_cifrado", { p_token: tokenTrabajador(), p_empresa: empresa_id });
    if (error) throw new Error(error.message);
    const c = data as { cifrado: string } | null;
    if (!c?.cifrado) return NextResponse.json({ ok: false, entorno, mensaje: "No hay certificado subido" });
    const ahora = new Date();
    const cuerpo = sobreSoap(
      xmlConsulta({ nif: String(emp.nif).toUpperCase().replace(/[^A-Z0-9]/g, ""), nombre: emp.razon_social }, ahora.getFullYear(), ahora.getMonth() + 1),
    );
    const http = await transporteHttps(ENDPOINTS[entorno], cuerpo, descifrarMaterial(c.cifrado), 8_000);
    if (/RespuestaConsultaFactuSistemaFacturacion/.test(http.cuerpo)) {
      const res = valor(http.cuerpo, "ResultadoConsulta");
      return NextResponse.json({
        ok: true,
        entorno,
        mensaje: `Conexión correcta con la AEAT (${entorno === "pruebas" ? "entorno de pruebas" : "producción"}). Registros este mes: ${res === "ConDatos" ? "sí" : "ninguno"}.`,
      });
    }
    const r = leerRespuesta(http.cuerpo);
    const detalle = r.tipo === "fault" ? r.mensaje : `HTTP ${http.status}`;
    return NextResponse.json({ ok: false, entorno, mensaje: `La AEAT respondió con un error: ${detalle}` });
  } catch (e) {
    return NextResponse.json({ ok: false, entorno, mensaje: `No se pudo conectar: ${(e as Error).message}` });
  }
}
