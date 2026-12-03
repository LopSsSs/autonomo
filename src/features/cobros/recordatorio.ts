import { enlaceMailto, enlaceWhatsApp } from "@/features/facturacion/compartir";
import { eur, fechaES } from "@/lib/utils";

export type DatosRecordatorio = {
  clienteNombre: string | null;
  email: string | null;
  telefono: string | null;
  numero: string;
  pendiente: number;
  vencimiento: string | null;
  diasVencida: number;
  emisor: string;
  iban: string | null;
};

/** Texto del recordatorio de pago (educado si está por vencer, firme pero cordial si ya venció). */
export function textoRecordatorio(d: DatosRecordatorio): { asunto: string; cuerpo: string } {
  const vencida = d.diasVencida > 0;
  const asunto = vencida ? `Recordatorio de pago · factura ${d.numero}` : `Factura ${d.numero} pendiente de pago`;
  const lineas = [
    d.clienteNombre ? `Hola ${d.clienteNombre},` : "Hola,",
    "",
    vencida
      ? `Te escribo para recordarte que la factura ${d.numero}, con vencimiento el ${fechaES(d.vencimiento)} (hace ${d.diasVencida} día${d.diasVencida === 1 ? "" : "s"}), sigue pendiente de pago por ${eur(d.pendiente)}.`
      : `Te recuerdo que la factura ${d.numero} tiene un importe pendiente de ${eur(d.pendiente)}${d.vencimiento ? ` con vencimiento el ${fechaES(d.vencimiento)}` : ""}.`,
  ];
  if (d.iban) lineas.push("", "Datos para el pago:", `IBAN: ${d.iban}`, `Concepto: ${d.numero}`);
  lineas.push("", vencida ? "Si ya lo has abonado, ignora este mensaje y disculpa las molestias." : "Gracias de antemano.", "", "Un saludo,", d.emisor);
  return { asunto, cuerpo: lineas.join("\n") };
}

/** Enlaces de un clic: correo (mailto) y WhatsApp (wa.me). */
export function enlacesRecordatorio(d: DatosRecordatorio): { mailto: string; whatsapp: string } {
  const { asunto, cuerpo } = textoRecordatorio(d);
  return { mailto: enlaceMailto(d.email, asunto, cuerpo), whatsapp: enlaceWhatsApp(d.telefono, cuerpo) };
}
