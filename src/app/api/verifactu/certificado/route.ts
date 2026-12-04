import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cifrarMaterial, ErrorCertificado, leerP12 } from "@/lib/verifactu/cert";
import { UUID } from "@/lib/verifactu/servidor";

export const dynamic = "force-dynamic";

const MAX = 64 * 1024;

/**
 * Subida del certificado electrónico (.p12/.pfx). La contraseña solo se usa para abrirlo en memoria y no se guarda
 * ni se registra. Se almacena cifrado (AES-256-GCM, clave en el servidor) mediante vf_certificado_guardar, que
 * exige ser titular o administrador de la empresa.
 */
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Envío no válido" }, { status: 400 });
  }
  const empresa = String(form.get("empresa_id") ?? "");
  const archivo = form.get("archivo");
  const password = String(form.get("password") ?? "");
  if (!UUID.test(empresa)) return NextResponse.json({ error: "Empresa no válida" }, { status: 400 });
  if (!(archivo instanceof Blob) || archivo.size === 0) return NextResponse.json({ error: "Seleccione el archivo del certificado" }, { status: 400 });
  if (archivo.size > MAX) return NextResponse.json({ error: "El archivo es demasiado grande para ser un certificado" }, { status: 400 });

  const sb = await createClient();
  const { data: emp } = await sb.from("empresas").select("id,nif").eq("id", empresa).maybeSingle();
  if (!emp) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  try {
    const { material, info } = leerP12(Buffer.from(await archivo.arrayBuffer()), password);
    const { error } = await sb.rpc("vf_certificado_guardar", {
      p_empresa: empresa,
      p_cifrado: cifrarMaterial(material),
      p_titular_nif: info.titularNif,
      p_titular_nombre: info.titularNombre,
      p_emisor: info.emisor,
      p_serie: info.numeroSerie,
      p_desde: info.validoDesde,
      p_hasta: info.validoHasta,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const nifEmpresa = String(emp.nif ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const aviso =
      info.titularNif && nifEmpresa && info.titularNif !== nifEmpresa
        ? `El certificado es de ${info.titularNif} y la empresa tiene NIF ${nifEmpresa}: solo funcionará si el titular está apoderado ante la AEAT para este trámite.`
        : null;
    return NextResponse.json({ ok: true, info, aviso });
  } catch (e) {
    const msg = e instanceof ErrorCertificado ? e.message : "No se pudo procesar el certificado";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
