/* PDF legal de presupuestos, albaranes, facturas y rectificativas.
 * Se genera en el NAVEGADOR (sin APIs de Node): importa este módulo con `await import(...)` desde componentes cliente. */
import * as React from "react";
import { Document, Page, Text, View, Image, StyleSheet, pdf } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { eur, fechaES } from "@/lib/utils";
import type { Empresa } from "@/components/providers/empresa-provider";
import { totalesLineas } from "@/features/facturacion/calculo";
import { TIPO_LABEL, TIPO_OPERACION_LABEL, type Documento, type Linea } from "@/features/facturacion/tipos";

export type DatosExtraPdf = {
  /** Datos del cliente (solo necesarios en borradores; al emitir la BD guarda la instantánea en `receptor_*`). */
  receptor?: { nombre: string; nif: string | null; direccion: string | null } | null;
  /** Factura rectificada (solo en rectificativas). */
  rectificada?: { numero_completo: string | null; fecha_emision: string | null } | null;
};

const NARANJA = "#C2410C";
const GRIS = "#52525B";
const LINEA = "#D4D4D8";

const s = StyleSheet.create({
  page: { paddingTop: 34, paddingBottom: 60, paddingHorizontal: 36, fontSize: 9, fontFamily: "Helvetica", color: "#18181B" },
  cabecera: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 18 },
  marca: { flexDirection: "row", flex: 1, paddingRight: 10 },
  cabeceraDer: { width: 190 },
  cabeceraDerConQr: { width: 170 },
  logo: { width: 38, height: 48, marginRight: 10, objectFit: "contain" },
  emisorNombre: { fontSize: 12, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  txtGris: { color: GRIS },
  titulo: { fontSize: 17, fontFamily: "Helvetica-Bold", color: NARANJA, textAlign: "right" },
  numero: { fontSize: 11, fontFamily: "Helvetica-Bold", textAlign: "right", marginTop: 2 },
  fechas: { textAlign: "right", marginTop: 4, color: GRIS },
  fechasLinea: { textAlign: "right", color: GRIS },
  caja: { borderWidth: 1, borderColor: LINEA, borderRadius: 4, padding: 8, marginBottom: 12 },
  etiqueta: { fontSize: 7, color: GRIS, textTransform: "uppercase", marginBottom: 3, fontFamily: "Helvetica-Bold" },
  rect: { borderWidth: 1, borderColor: NARANJA, borderRadius: 4, padding: 8, marginBottom: 12, backgroundColor: "#FFF7ED" },
  thead: { flexDirection: "row", backgroundColor: "#F4F4F5", borderBottomWidth: 1, borderBottomColor: LINEA, paddingVertical: 4, paddingHorizontal: 4 },
  fila: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINEA, paddingVertical: 4, paddingHorizontal: 4 },
  th: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: GRIS },
  cConcepto: { flex: 5 },
  cCant: { flex: 1.1, textAlign: "right" },
  cPrecio: { flex: 1.6, textAlign: "right" },
  cDto: { flex: 1, textAlign: "right" },
  cIva: { flex: 1.5, textAlign: "right" },
  cImporte: { flex: 1.7, textAlign: "right" },
  resumen: { marginTop: 12, flexDirection: "row", justifyContent: "flex-end" },
  resumenCol: { width: "62%" },
  filaDesglose: { flexDirection: "row", paddingVertical: 2 },
  dEtq: { flex: 2.2 },
  dNum: { flex: 1.6, textAlign: "right" },
  filaTotal: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  total: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#18181B", marginTop: 4, paddingTop: 5 },
  totalTxt: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  pie: { marginTop: 14 },
  bloque: { marginBottom: 8 },
  // Especificación AEAT QR v0.5.0: tamaño 30-40 mm (96pt ≈ 33,9 mm) y zona tranquila ≥ 2 mm (recomendado 6 mm ≈ 17pt).
  qrBloque: { width: 138, alignItems: "center" },
  qrMarco: { padding: 17, backgroundColor: "#FFFFFF" },
  qr: { width: 96, height: 96 },
  qrTexto: { fontSize: 9, textAlign: "center", color: "#18181B", lineHeight: 1.25 },
  verifactu: { fontSize: 7.5, color: GRIS, marginTop: 3 },
  marcaAgua: { position: "absolute", top: 330, left: 90, fontSize: 70, color: "#E4E4E7", transform: "rotate(-30deg)", fontFamily: "Helvetica-Bold" },
  pagina: { position: "absolute", bottom: 26, left: 36, right: 36, fontSize: 7.5, color: GRIS, textAlign: "center" },
});

const NUM = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 4 });
const PCT = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

/**
 * Indica si la URL del QR corresponde a un sistema VERI*FACTU (`/ValidarQR?`). Los QR antiguos de la modalidad
 * NO VERI*FACTU (`/ValidarQRNoVerifactu?`, ya retirada) devuelven `false` y no llevan la leyenda VERI*FACTU.
 */
export function esQrVerifactu(url: string | null): boolean {
  return typeof url === "string" && url.includes("/ValidarQR?");
}

function etiquetaIvaLinea(l: Linea): string {
  if (l.tipo_operacion !== "general") return TIPO_OPERACION_LABEL[l.tipo_operacion];
  if (l.exento) return "Exento";
  return `${PCT.format(Number(l.iva_pct))} %`;
}

type PropsPdf = {
  doc: Documento;
  lineas: Linea[];
  empresa: Empresa;
  extra?: DatosExtraPdf;
  logo: string | null;
  qr: string | null;
};

export function DocumentoPdf({ doc, lineas, empresa, extra, logo, qr }: PropsPdf) {
  const tot = totalesLineas(lineas);
  const emitido = Boolean(doc.emitido_at);
  const esFactura = doc.tipo === "factura" || doc.tipo === "rectificativa";
  const emisorNombre = doc.emisor_nombre ?? empresa.razon_social;
  const emisorNif = doc.emisor_nif ?? empresa.nif;
  const emisorDir = [empresa.direccion, [empresa.cp, empresa.ciudad].filter(Boolean).join(" "), empresa.provincia].filter(Boolean).join(", ");
  const contacto = [empresa.email, empresa.telefono].filter(Boolean).join(" - ");
  const receptorNombre = doc.receptor_nombre ?? extra?.receptor?.nombre ?? "";
  const receptorNif = doc.receptor_nif ?? extra?.receptor?.nif ?? null;
  const receptorDir = doc.receptor_direccion ?? extra?.receptor?.direccion ?? null;
  const iban = doc.iban_cobro ?? empresa.iban;
  const huella = doc.hash_actual ? `${doc.hash_actual.slice(0, 16)}...` : null;
  const etiquetaFin = esFactura ? "Vencimiento" : "Válido hasta";
  const mostrarQr = Boolean(esFactura && emitido && qr);

  return (
    <Document title={`${TIPO_LABEL[doc.tipo]} ${doc.numero_completo ?? "borrador"}`} author={emisorNombre} language="es">
      <Page size="A4" style={s.page}>
        {!emitido && (
          <Text style={s.marcaAgua} fixed>
            BORRADOR
          </Text>
        )}

        <View style={s.cabecera}>
          <View style={s.marca}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf: el PDF no admite alt */}
            {logo ? <Image src={logo} style={s.logo} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={s.emisorNombre}>{emisorNombre}</Text>
              <Text>NIF: {emisorNif}</Text>
              {emisorDir ? <Text style={s.txtGris}>{emisorDir}</Text> : null}
              {contacto ? <Text style={s.txtGris}>{contacto}</Text> : null}
            </View>
          </View>
          {mostrarQr && qr ? (
            <View style={s.qrBloque} wrap={false}>
              <Text style={s.qrTexto}>QR tributario:</Text>
              <View style={s.qrMarco}>
                {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf: el PDF no admite alt */}
                <Image src={qr} style={s.qr} />
              </View>
              {esQrVerifactu(doc.qr_payload) ? (
                <Text style={s.qrTexto}>{"Factura verificable en la sede\nelectrónica de la AEAT"}</Text>
              ) : null}
            </View>
          ) : null}
          <View style={mostrarQr ? s.cabeceraDerConQr : s.cabeceraDer}>
            <Text style={s.titulo}>{TIPO_LABEL[doc.tipo].toUpperCase()}</Text>
            <Text style={s.numero}>{doc.numero_completo ?? "Sin numerar"}</Text>
            <Text style={s.fechas}>Fecha: {fechaES(doc.fecha_emision)}</Text>
            {doc.fecha_vencimiento ? (
              <Text style={s.fechasLinea}>
                {etiquetaFin}: {fechaES(doc.fecha_vencimiento)}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={s.caja} wrap={false}>
          <Text style={s.etiqueta}>Cliente</Text>
          <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 10 }}>{receptorNombre || "-"}</Text>
          {receptorNif ? <Text>NIF: {receptorNif}</Text> : null}
          {receptorDir ? <Text style={s.txtGris}>{receptorDir}</Text> : null}
        </View>

        {doc.tipo === "rectificativa" ? (
          <View style={s.rect} wrap={false}>
            <Text style={s.etiqueta}>Factura rectificativa</Text>
            <Text>
              Rectifica la factura nº {extra?.rectificada?.numero_completo ?? "-"} de fecha {fechaES(extra?.rectificada?.fecha_emision)}.
            </Text>
            <Text style={{ marginTop: 2 }}>Causa de la rectificación: {doc.motivo_rectificacion || "-"}</Text>
          </View>
        ) : null}

        <View style={s.thead} fixed>
          <Text style={[s.th, s.cConcepto]}>Concepto</Text>
          <Text style={[s.th, s.cCant]}>Cant.</Text>
          <Text style={[s.th, s.cPrecio]}>Precio</Text>
          <Text style={[s.th, s.cDto]}>Dto.</Text>
          <Text style={[s.th, s.cIva]}>IVA</Text>
          <Text style={[s.th, s.cImporte]}>Importe</Text>
        </View>
        {lineas.map((l) => (
          <View key={l.id} style={s.fila} wrap={false}>
            <Text style={s.cConcepto}>{l.concepto}</Text>
            <Text style={s.cCant}>{NUM.format(Number(l.cantidad))}</Text>
            <Text style={s.cPrecio}>{eur(l.precio_unitario)}</Text>
            <Text style={s.cDto}>{Number(l.descuento_pct) ? `${PCT.format(Number(l.descuento_pct))} %` : ""}</Text>
            <Text style={s.cIva}>{etiquetaIvaLinea(l)}</Text>
            <Text style={s.cImporte}>{eur(l.base)}</Text>
          </View>
        ))}

        <View style={s.resumen} wrap={false}>
          <View style={s.resumenCol}>
            <View style={s.filaDesglose}>
              <Text style={[s.th, s.dEtq]}>Desglose</Text>
              <Text style={[s.th, s.dNum]}>Base</Text>
              <Text style={[s.th, s.dNum]}>Cuota</Text>
              <Text style={[s.th, s.dNum]}>Recargo</Text>
            </View>
            {tot.desglose.map((d) => (
              <View key={d.clave} style={s.filaDesglose}>
                <Text style={s.dEtq}>
                  {d.etiqueta}
                  {d.recargoPct ? ` (+RE ${PCT.format(d.recargoPct)} %)` : ""}
                </Text>
                <Text style={s.dNum}>{eur(d.base)}</Text>
                <Text style={s.dNum}>{eur(d.cuota)}</Text>
                <Text style={s.dNum}>{d.recargo ? eur(d.recargo) : "-"}</Text>
              </View>
            ))}
            <View style={{ height: 6 }} />
            <View style={s.filaTotal}>
              <Text>Base imponible</Text>
              <Text>{eur(tot.base)}</Text>
            </View>
            <View style={s.filaTotal}>
              <Text>IVA</Text>
              <Text>{eur(tot.iva)}</Text>
            </View>
            {tot.recargo !== 0 ? (
              <View style={s.filaTotal}>
                <Text>Recargo de equivalencia</Text>
                <Text>{eur(tot.recargo)}</Text>
              </View>
            ) : null}
            {tot.retencion !== 0 ? (
              <View style={s.filaTotal}>
                <Text>Retención IRPF</Text>
                <Text>-{eur(tot.retencion)}</Text>
              </View>
            ) : null}
            <View style={s.total}>
              <Text style={s.totalTxt}>TOTAL</Text>
              <Text style={s.totalTxt}>{eur(doc.total)}</Text>
            </View>
          </View>
        </View>

        <View style={s.pie} wrap={false}>
          {esFactura && (doc.forma_pago || iban) ? (
            <View style={s.bloque}>
              <Text style={s.etiqueta}>Forma de pago</Text>
              {doc.forma_pago ? <Text>{doc.forma_pago}</Text> : null}
              {iban ? <Text>IBAN: {iban}</Text> : null}
            </View>
          ) : null}
          {doc.notas ? (
            <View style={s.bloque}>
              <Text style={s.etiqueta}>Notas</Text>
              <Text>{doc.notas}</Text>
            </View>
          ) : null}
          {esFactura && emitido && huella ? <Text style={s.verifactu}>Huella: {huella}</Text> : null}
        </View>

        <Text
          style={s.pagina}
          render={({ pageNumber, totalPages }) => `${emisorNombre} - ${doc.numero_completo ?? "Borrador"} - Página ${pageNumber} de ${totalPages}`}
          fixed
        />
      </Page>
    </Document>
  );
}

async function urlADataUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const b = await r.blob();
    return await new Promise<string>((ok, ko) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => ko(fr.error);
      fr.readAsDataURL(b);
    });
  } catch {
    return null;
  }
}

/** Genera el PDF en el navegador. `extra` aporta cliente (borradores) y factura rectificada (rectificativas). */
export async function generarPdfBlob(doc: Documento, lineas: Linea[], empresa: Empresa, extra?: DatosExtraPdf): Promise<Blob> {
  const llevaQr = Boolean(doc.qr_payload && doc.emitido_at && (doc.tipo === "factura" || doc.tipo === "rectificativa"));
  const [logo, qr] = await Promise.all([
    urlADataUrl("/logo.png"),
    llevaQr && doc.qr_payload
      ? QRCode.toDataURL(doc.qr_payload, { margin: 0, width: 384, errorCorrectionLevel: "M" })
      : Promise.resolve<string | null>(null),
  ]);
  return pdf(<DocumentoPdf doc={doc} lineas={lineas} empresa={empresa} extra={extra} logo={logo} qr={qr} />).toBlob();
}
