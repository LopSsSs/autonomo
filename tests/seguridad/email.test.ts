import { describe, expect, it } from "vitest";
import { CuerpoEnvio, enlacePermitido, enviarEmail, limpiarCabecera, proveedorConfigurado } from "@/lib/email/enviar";

const SB = "https://abcd.supabase.co";
const ENV_RESEND = { EMAIL_REMITENTE: "facturas@ejemplo.es", RESEND_API_KEY: "re_prueba" };

describe("Envío de documentos por email", () => {
  it("solo acepta enlaces firmados del Storage del propio proyecto", () => {
    expect(enlacePermitido(`${SB}/storage/v1/object/sign/pdfs/a.pdf?token=x`, SB)).toBe(true);
    expect(enlacePermitido("https://malo.example/storage/v1/object/sign/x", SB)).toBe(false);
    expect(enlacePermitido(`http://abcd.supabase.co/storage/v1/object/sign/x`, SB)).toBe(false);
    expect(enlacePermitido(`${SB}/auth/v1/verify`, SB)).toBe(false);
    expect(enlacePermitido("no es url", SB)).toBe(false);
  });
  it("el asunto no admite saltos de línea (inyección de cabeceras)", () => {
    expect(limpiarCabecera("Factura\r\nBcc: victima@x.es")).toBe("Factura Bcc: victima@x.es");
  });
  it("el navegador no puede mandar texto libre: el esquema solo acepta documento, destinatario y enlace", () => {
    const r = CuerpoEnvio.safeParse({ documento_id: "00000000-0000-4000-8000-000000000000", para: "a@b.es", enlace: `${SB}/x`, cuerpo: "spam" });
    expect(r.success && !("cuerpo" in r.data)).toBe(true);
    expect(CuerpoEnvio.safeParse({ documento_id: "x", para: "a@b.es", enlace: `${SB}/x` }).success).toBe(false);
  });
  it("sin remitente válido no hay proveedor (se usa mailto)", () => {
    expect(proveedorConfigurado({})).toBeNull();
    expect(proveedorConfigurado({ RESEND_API_KEY: "re_x", EMAIL_REMITENTE: "no-es-email" })).toBeNull();
    expect(proveedorConfigurado(ENV_RESEND)).toBe("resend");
    expect(proveedorConfigurado({ EMAIL_REMITENTE: "a@b.es", SMTP_HOST: "h", SMTP_USER: "u", SMTP_PASS: "p" })).toBe("smtp");
  });
  it("Resend recibe remitente saneado, asunto limpio y responder-a la empresa", async () => {
    let enviado: Record<string, unknown> = {};
    const f = (async (_u: string, init?: RequestInit) => {
      enviado = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
    }) as typeof fetch;
    const r = await enviarEmail({ para: "cli@ej.es", asunto: "Factura F-1\nX", cuerpo: "hola", responderA: "yo@ej.es", remitenteNombre: 'Laura "<Demo>"' }, ENV_RESEND, f);
    expect(r).toEqual({ ok: true, proveedor: "resend", idExterno: "msg_1" });
    expect(enviado.subject).toBe("Factura F-1 X");
    expect(enviado.from).toBe("Laura Demo <facturas@ejemplo.es>");
    expect(enviado.reply_to).toBe("yo@ej.es");
    expect(enviado.to).toEqual(["cli@ej.es"]);
  });
  it("un rechazo del proveedor no expone su mensaje", async () => {
    const f = (async () => new Response(JSON.stringify({ message: "detalle interno" }), { status: 422 })) as typeof fetch;
    const r = await enviarEmail({ para: "a@b.es", asunto: "x", cuerpo: "y", responderA: null, remitenteNombre: "Y" }, ENV_RESEND, f);
    expect(r).toEqual({ ok: false, proveedor: "resend", error: "Resend HTTP 422" });
  });
});
