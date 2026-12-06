import { huellaAlta, huellaAnulacion } from "@/lib/verifactu/huella";
import type { ElementoLote, SistemaInformatico } from "@/lib/verifactu/xml";

/** Datos de PRUEBA (NIF de los ejemplos oficiales de la AEAT). Solo se usan en los tests. */
export const SISTEMA_PRUEBA: SistemaInformatico = {
  nombreRazon: "Productor de prueba",
  nif: "89890001K",
  nombreSistema: "Autonomo",
  idSistema: "AU",
  version: "0.1.0",
  numeroInstalacion: "AUT-PRUEBA-1",
  soloVerifactu: "S",
  multiOT: "S",
  indicadorMultiplesOT: "N",
};
export const OBLIGADO_PRUEBA = { nif: "89890001K", nombre: "Certificado Uno Telematicas" };

const TS = "2026-12-04T10:00:00+01:00";

export function altaPrueba(opc: Partial<{ num: string; prev: string | null; rect: boolean; extranjero: boolean }> = {}): ElementoLote {
  const num = opc.num ?? "F-2026-0001";
  const tipo = opc.rect ? "R1" : "F1";
  const cuota = opc.rect ? "-21.00" : "25.20";
  const importe = opc.rect ? "-121.00" : "170.20";
  const prev = opc.prev ?? null;
  const huella = huellaAlta({
    idEmisorFactura: "89890001K", numSerieFactura: num, fechaExpedicionFactura: "04-12-2026", tipoFactura: tipo,
    cuotaTotal: cuota, importeTotal: importe, huellaAnterior: prev, fechaHoraHusoGenRegistro: TS,
  });
  return {
    registro: {
      id: "00000000-0000-0000-0000-000000000001", tipo: "alta", seq: prev ? 2 : 1,
      id_emisor: "89890001K", num_serie: num, fecha_expedicion: "04-12-2026", tipo_factura: tipo,
      cuota_total: cuota, importe_total: importe, subsanacion: null, rechazo_previo: null, sin_registro_previo: null,
      prev_id_emisor: prev ? "89890001K" : null, prev_num_serie: prev ? "F-2026-0000" : null,
      prev_fecha_expedicion: prev ? "03-12-2026" : null, huella_anterior: prev,
      fecha_hora_huso: TS, huella, motivo: null, xml: null,
    },
    documento: {
      tipo: opc.rect ? "rectificativa" : "factura",
      receptor_nif: opc.extranjero ? "FR12345678901" : "B12345674",
      receptor_nombre: "Cliente & Hijos <SL>",
      emisor_nombre: "Certificado Uno Telematicas",
      motivo_rectificacion: opc.rect ? "Descuento por pronto pago" : null,
      notas: null,
      pais_receptor: opc.extranjero ? "FR" : "ES",
      rectificada: opc.rect ? { nif: "89890001K", numero: "F-2026-0001", fecha: "04-12-2026" } : null,
    },
    lineas: opc.rect
      ? [{ concepto: "Abono", base: -100, iva_pct: 21, cuota_iva: -21, exento: false, tipo_operacion: "general", recargo_eq_pct: 0, cuota_recargo: 0 }]
      : [
          { concepto: "Diseño web", base: 100, iva_pct: 21, cuota_iva: 21, exento: false, tipo_operacion: "general", recargo_eq_pct: 0, cuota_recargo: 0 },
          { concepto: "Libro", base: 20, iva_pct: 4, cuota_iva: 0.8, exento: false, tipo_operacion: "general", recargo_eq_pct: 0, cuota_recargo: 0 },
          { concepto: "Libro 2", base: 85, iva_pct: 4, cuota_iva: 3.4, exento: false, tipo_operacion: "general", recargo_eq_pct: 0, cuota_recargo: 0 },
          { concepto: "Formación", base: -60, iva_pct: 0, cuota_iva: 0, exento: true, tipo_operacion: "exento", recargo_eq_pct: 0, cuota_recargo: 0 },
        ],
  };
}

export function anulacionPrueba(prev: string): ElementoLote {
  const huella = huellaAnulacion({
    idEmisorFacturaAnulada: "89890001K", numSerieFacturaAnulada: "F-2026-0001", fechaExpedicionFacturaAnulada: "04-12-2026",
    huellaAnterior: prev, fechaHoraHusoGenRegistro: TS,
  });
  const a = altaPrueba();
  return {
    ...a,
    registro: {
      ...a.registro, id: "00000000-0000-0000-0000-000000000002", tipo: "anulacion", seq: 2,
      tipo_factura: null, cuota_total: null, importe_total: null,
      prev_id_emisor: "89890001K", prev_num_serie: "F-2026-0001", prev_fecha_expedicion: "04-12-2026",
      huella_anterior: prev, huella,
    },
  };
}

/* ─────────────── Respuestas de la AEAT simuladas (SOLO PARA TESTS; formato de RespuestaSuministro.xsd) ─────────────── */
const NS_R = "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/RespuestaSuministro.xsd";
const NS_I = "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd";
export type LineaSim = {
  num: string;
  op?: "Alta" | "Anulacion";
  estado: "Correcto" | "AceptadoConErrores" | "Incorrecto";
  codigo?: string;
  desc?: string;
  duplicado?: "Correcta" | "AceptadaConErrores" | "Anulada";
};
export function respuestaSimulada(estadoEnvio: string, lineas: LineaSim[], opc: { csv?: string; espera?: number } = {}): string {
  const l = lineas
    .map(
      (x) =>
        `<tikR:RespuestaLinea><tikR:IDFactura><tik:IDEmisorFactura>89890001K</tik:IDEmisorFactura><tik:NumSerieFactura>${x.num}</tik:NumSerieFactura>` +
        `<tik:FechaExpedicionFactura>04-12-2026</tik:FechaExpedicionFactura></tikR:IDFactura>` +
        `<tikR:Operacion><tik:TipoOperacion>${x.op ?? "Alta"}</tik:TipoOperacion></tikR:Operacion>` +
        `<tikR:EstadoRegistro>${x.estado}</tikR:EstadoRegistro>` +
        (x.codigo ? `<tikR:CodigoErrorRegistro>${x.codigo}</tikR:CodigoErrorRegistro>` : "") +
        (x.desc ? `<tikR:DescripcionErrorRegistro>${x.desc}</tikR:DescripcionErrorRegistro>` : "") +
        (x.duplicado
          ? `<tikR:RegistroDuplicado><tik:IdPeticionRegistroDuplicado>202612041000001</tik:IdPeticionRegistroDuplicado>` +
            `<tik:EstadoRegistroDuplicado>${x.duplicado}</tik:EstadoRegistroDuplicado></tikR:RegistroDuplicado>`
          : "") +
        `</tikR:RespuestaLinea>`,
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Header/><env:Body>` +
    `<tikR:RespuestaRegFactuSistemaFacturacion xmlns:tikR="${NS_R}" xmlns:tik="${NS_I}">` +
    (opc.csv ? `<tikR:CSV>${opc.csv}</tikR:CSV>` : "") +
    `<tikR:Cabecera><tik:ObligadoEmision><tik:NombreRazon>Certificado Uno Telematicas</tik:NombreRazon><tik:NIF>89890001K</tik:NIF></tik:ObligadoEmision></tikR:Cabecera>` +
    `<tikR:TiempoEsperaEnvio>${opc.espera ?? 60}</tikR:TiempoEsperaEnvio><tikR:EstadoEnvio>${estadoEnvio}</tikR:EstadoEnvio>${l}` +
    `</tikR:RespuestaRegFactuSistemaFacturacion></env:Body></env:Envelope>`
  );
}
export const FAULT_SIMULADO =
  `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault>` +
  `<faultcode>env:Client</faultcode><faultstring>Codigo[4102].El XML no cumple el esquema</faultstring></env:Fault></env:Body></env:Envelope>`;
