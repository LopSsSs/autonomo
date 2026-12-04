import { describe, it, expect } from "vitest";
import { cadenaAlta, huellaAlta, huellaAnulacion, urlQr, type RegistroAltaHuella } from "../../src/lib/verifactu/huella";

// Ejemplos oficiales: AEAT «especificaciones huella o hash» v0.1.2, apartado 6.
const caso1: RegistroAltaHuella = {
  idEmisorFactura: "89890001K",
  numSerieFactura: "12345678/G33",
  fechaExpedicionFactura: "01-01-2024",
  tipoFactura: "F1",
  cuotaTotal: "12.35",
  importeTotal: "123.45",
  huellaAnterior: null,
  fechaHoraHusoGenRegistro: "2024-01-01T19:20:30+01:00",
};
const H1 = "3C464DAF61ACB827C65FDA19F352A4E3BDC2C640E9E9FC4CC058073F38F12F60";
const H2 = "F7B94CFD8924EDFF273501B01EE5153E4CE8F259766F88CF6ACB8935802A2B97";
const H3 = "177547C0D57AC74748561D054A9CEC14B4C4EA23D1BEFD6F2E69E3A388F90C68";

describe("huella Veri*factu (ejemplos oficiales AEAT)", () => {
  it("caso 1: primer registro de alta", () => {
    expect(cadenaAlta(caso1)).toBe(
      "IDEmisorFactura=89890001K&NumSerieFactura=12345678/G33&FechaExpedicionFactura=01-01-2024&TipoFactura=F1&CuotaTotal=12.35&ImporteTotal=123.45&Huella=&FechaHoraHusoGenRegistro=2024-01-01T19:20:30+01:00",
    );
    expect(huellaAlta(caso1)).toBe(H1);
  });

  it("caso 2: alta encadenada", () => {
    expect(
      huellaAlta({ ...caso1, numSerieFactura: "12345679/G34", huellaAnterior: H1, fechaHoraHusoGenRegistro: "2024-01-01T19:20:35+01:00" }),
    ).toBe(H2);
  });

  it("caso 3: anulación encadenada", () => {
    expect(
      huellaAnulacion({
        idEmisorFacturaAnulada: "89890001K",
        numSerieFacturaAnulada: "12345679/G34",
        fechaExpedicionFacturaAnulada: "01-01-2024",
        huellaAnterior: H2,
        fechaHoraHusoGenRegistro: "2024-01-01T19:20:40+01:00",
      }),
    ).toBe(H3);
  });

  it("los espacios al inicio y final no cambian la huella", () => {
    expect(huellaAlta({ ...caso1, numSerieFactura: "    12345678/G33  " })).toBe(H1);
  });
});

describe("URL del QR (AEAT código QR v0.5.0)", () => {
  it("ejemplo oficial de «URL encoding» en pruebas", () => {
    expect(
      urlQr({ nif: "89890001K", numSerie: "12345678&G33", fecha: "01-01-2024", importe: "241.4", verifactu: true, entorno: "pruebas" }),
    ).toBe("https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=12345678%26G33&fecha=01-01-2024&importe=241.4");
  });

  it("sistema no verificable en producción", () => {
    expect(
      urlQr({ nif: "89890001K", numSerie: "12345678-G33", fecha: "01-09-2024", importe: "241.4", verifactu: false, entorno: "produccion" }),
    ).toBe(
      "https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu?nif=89890001K&numserie=12345678-G33&fecha=01-09-2024&importe=241.4",
    );
  });
});
