import { describe, expect, it } from "vitest";
import {
  agruparDesglose, borradorDesdeFila, borradorDesdeParseo, borradorVacio, evaluarBorrador, filaBien, filaGasto, filasIva,
  ivaDeducible, necesitaBienInversion, rangoPeriodo, rutaArchivo, sincronizarBien, tipoDocumentoEfectivo,
  totalesBorrador, totalesLista,
} from "@/features/gastos/reglas";
import { parseTicket } from "@/lib/scanner/parse-ticket";
import type { BorradorGasto } from "@/lib/scanner/tipos";

const HOY = "2026-12-02";
const EMPRESA = "09b4a0ba-3141-4d23-831f-9db630b60d10";
const ID = "5f3c1a52-2c1d-4d0e-9b53-0f1f3b8d7a11";

function base(extra: Partial<BorradorGasto> = {}): BorradorGasto {
  return {
    ...borradorVacio(HOY),
    proveedor_nombre: "Papelería Central S.L.",
    proveedor_nif: "A58818501",
    numero_factura: "F-2026-001",
    desglose: [{ iva_pct: 21, base: 100, cuota: 21 }],
    ...extra,
  };
}

describe("totales", () => {
  it("suma base, IVA y recargo; la retención no entra en el total guardado", () => {
    const t = totalesBorrador(base({ desglose: [{ iva_pct: 21, base: 100, cuota: 21 }, { iva_pct: 10, base: 50, cuota: 5 }], recargo_eq: 1.2, retencion_irpf: 15 }));
    expect(t).toEqual({ base: 150, cuota: 26, recargo: 1.2, total: 177.2, retencion: 15, liquido: 162.2 });
  });
});

describe("ticket simplificado", () => {
  it("sin NIF del receptor se trata como ticket y el IVA no es deducible", () => {
    const b = base({ tipo_documento: "factura_completa", nif_receptor_presente: false });
    expect(tipoDocumentoEfectivo(b)).toBe("ticket_simplificado");
    expect(ivaDeducible(b)).toBe(false);
    const fila = filaGasto(b);
    expect(fila.tipo_documento).toBe("ticket_simplificado");
    expect(fila.iva_deducible).toBe(false);
  });
  it("factura completa con NIF del receptor deduce el IVA", () => {
    const b = base();
    expect(ivaDeducible(b)).toBe(true);
    expect(filaGasto(b).iva_deducible).toBe(true);
  });
  it("avisa de que el IVA de un ticket no es deducible", () => {
    const { avisos, errores } = evaluarBorrador(base({ tipo_documento: "ticket_simplificado" }), HOY);
    expect(errores).toEqual([]);
    expect(avisos.some((a) => a.includes("NO es deducible"))).toBe(true);
  });
});

describe("efectivo", () => {
  it("avisa (sin bloquear) del efectivo a partir de 1.000 €", () => {
    const b = base({ metodo_pago: "efectivo", desglose: [{ iva_pct: 21, base: 826.45, cuota: 173.55 }] });
    expect(totalesBorrador(b).total).toBe(1000);
    const ev = evaluarBorrador(b, HOY);
    expect(ev.errores).toEqual([]);
    expect(ev.avisos.some((a) => a.includes("25 %"))).toBe(true);
  });
  it("permite efectivo por debajo de 1.000 €", () => {
    const b = base({ metodo_pago: "efectivo", desglose: [{ iva_pct: 21, base: 826.44, cuota: 173.55 }] });
    expect(evaluarBorrador(b, HOY).errores).toEqual([]);
  });
  it("no bloquea tarjeta con importes altos", () => {
    const b = base({ metodo_pago: "tarjeta", desglose: [{ iva_pct: 21, base: 5000, cuota: 1050 }] });
    expect(evaluarBorrador(b, HOY).errores).toEqual([]);
  });
});

describe("justificación de dietas y kilometraje", () => {
  it.each(["dietas", "kilometraje"] as const)("%s exige justificación", (categoria) => {
    expect(evaluarBorrador(base({ categoria }), HOY).errores.some((e) => e.includes("justificación"))).toBe(true);
    expect(evaluarBorrador(base({ categoria, justificacion: "Visita a cliente, Valencia, 12-11-2026" }), HOY).errores).toEqual([]);
  });
});

describe("bien de inversión", () => {
  const equipo = (baseImp: number) => base({ categoria: "equipos", concepto: "Portátil", desglose: [{ iva_pct: 21, base: baseImp, cuota: Math.round(baseImp * 21) / 100 }] });
  it("equipos con base > 300 € se amortizan (alta como bien)", () => {
    expect(necesitaBienInversion(equipo(300.01))).toBe(true);
    expect(necesitaBienInversion(equipo(300))).toBe(false);
    expect(necesitaBienInversion({ ...equipo(5000), categoria: "software" })).toBe(false);
  });
  it("sincronizarBien crea y retira el borrador del bien", () => {
    const con = sincronizarBien(equipo(4000));
    expect(con.bien?.descripcion).toBe("Portátil");
    expect(con.bien?.vida_util_anios).toBe(4);
    expect(sincronizarBien({ ...con, categoria: "software" }).bien).toBeNull();
  });
  it("sin descripción del bien no se puede guardar", () => {
    const b = sincronizarBien(equipo(4000));
    expect(evaluarBorrador({ ...b, bien: { ...b.bien!, descripcion: "" } }, HOY).errores.some((e) => e.includes("bien de inversión"))).toBe(true);
  });
  it("filaBien usa la base como valor y el IVA solo si es deducible", () => {
    const b = sincronizarBien(equipo(4000));
    expect(filaBien(b, EMPRESA, ID)).toMatchObject({ valor_adquisicion: 4000, iva_soportado: 840, gasto_id: ID, empresa_id: EMPRESA, vida_util_anios: 4 });
    expect(filaBien({ ...b, tipo_documento: "ticket_simplificado" }, EMPRESA, ID)?.iva_soportado).toBe(0);
    expect(filaBien(base(), EMPRESA, ID)).toBeNull();
  });
});

describe("filas de base de datos", () => {
  it("una fila de gastos_iva por tipo, sumando duplicados y descartando vacías", () => {
    const b = base({ desglose: [{ iva_pct: 21, base: 100, cuota: 21 }, { iva_pct: 21, base: 50, cuota: 10.5 }, { iva_pct: 4, base: 0, cuota: 0 }, { iva_pct: 10, base: 20, cuota: 2 }] });
    expect(agruparDesglose(b.desglose)).toEqual([{ iva_pct: 21, base: 150, cuota: 31.5 }, { iva_pct: 10, base: 20, cuota: 2 }]);
    expect(filasIva(b, EMPRESA, ID)).toHaveLength(2);
    expect(filasIva(b, EMPRESA, ID)[0]).toMatchObject({ empresa_id: EMPRESA, gasto_id: ID, iva_pct: 21 });
  });
  it("normaliza NIF y deja a null los textos vacíos; la retención sin tipo pasa a profesional", () => {
    const fila = filaGasto(base({ proveedor_nif: "a-58.818.501", numero_factura: " ", retencion_irpf: 15, tipo_retencion: "ninguna" }));
    expect(fila.proveedor_nif).toBe("A58818501");
    expect(fila.numero_factura).toBeNull();
    expect(fila.tipo_retencion).toBe("profesional");
  });
  it("sin retención el tipo queda en ninguna; el alquiler se conserva (modelo 115)", () => {
    expect(filaGasto(base({ tipo_retencion: "alquiler", retencion_irpf: 0 })).tipo_retencion).toBe("ninguna");
    expect(filaGasto(base({ tipo_retencion: "alquiler", retencion_irpf: 19 })).tipo_retencion).toBe("alquiler");
  });
  it("la ruta del PDF es <empresa>/<yyyy-mm>/<uuid>.pdf", () => {
    expect(rutaArchivo(EMPRESA, "2026-11-30", ID)).toBe(`${EMPRESA}/2026-11/${ID}.pdf`);
  });
});

describe("desde el OCR", () => {
  it("propone un borrador coherente a partir de un ticket de texto", () => {
    const p = parseTicket(
      ["BAR LA PLAZA S.L.", "CIF B12345674", "Fecha: 28/11/2026", "Ticket 4821", "Menú del día 2", "Base 10% 18,18", "IVA 10% 1,82", "TOTAL 20,00 €", "Pago con tarjeta VISA"].join("\n"),
      { nifEmpresa: "12345678Z", hoy: new Date("2026-12-02T12:00:00Z") },
    );
    const b = borradorDesdeParseo(p, HOY);
    expect(b.fecha).toBe("2026-11-28");
    expect(b.tipo_documento).toBe("ticket_simplificado");
    expect(b.metodo_pago).toBe("tarjeta");
    expect(totalesBorrador(b).total).toBe(20);
  });
  it("sin desglose propone 21 % calculado desde el total", () => {
    const p = { ...parseTicket("", {}), total: 121 };
    expect(borradorDesdeParseo(p, HOY).desglose).toEqual([{ iva_pct: 21, base: 100, cuota: 21 }]);
  });
});

describe("edición", () => {
  it("reconstruye el borrador desde las filas de la BD (importes como cadena)", () => {
    const b = borradorDesdeFila(
      {
        id: ID, fecha: "2026-11-02", proveedor_nombre: "ACME", proveedor_nif: "B12345674", numero_factura: "7", concepto: null,
        base_imponible: "100.00", cuota_iva: "21.00", recargo_eq: "0.00", retencion_irpf: "0.00", total: "121.00", categoria: "software",
        deducible_pct: "100.00", archivo_path: null, validado: true, tipo_documento: "factura_completa", metodo_pago: "tarjeta",
        nif_receptor_presente: true, iva_deducible: true, afecto_actividad: true, epigrafe_id: null, tipo_retencion: "ninguna",
        justificacion: null, notas: null, es_bien_inversion: false, pdf_paginas: 1,
      },
      [{ iva_pct: "21.00", base: "100.00", cuota: "21.00" }],
      null,
    );
    expect(b.desglose).toEqual([{ iva_pct: 21, base: 100, cuota: 21 }]);
    expect(b.deducible_pct).toBe(100);
    expect(b.concepto).toBe("");
  });
});

describe("periodos y totales del listado", () => {
  const hoy = new Date(2026, 10, 15); // 15-nov-2026
  it("calcula mes, trimestre y año", () => {
    expect(rangoPeriodo("mes", hoy)).toEqual({ desde: "2026-11-01", hasta: "2026-11-30" });
    expect(rangoPeriodo("trimestre", hoy)).toEqual({ desde: "2026-10-01", hasta: "2026-12-31" });
    expect(rangoPeriodo("anio", hoy)).toEqual({ desde: "2026-01-01", hasta: "2026-12-31" });
    expect(rangoPeriodo("anio_anterior", hoy)).toEqual({ desde: "2025-01-01", hasta: "2025-12-31" });
    expect(rangoPeriodo("todo", hoy)).toEqual({ desde: null, hasta: null });
  });
  it("el IVA soportado excluye tickets y lo deducible respeta % y afección", () => {
    const t = totalesLista([
      { base_imponible: "100", cuota_iva: "21", total: "121", deducible_pct: "100", afecto_actividad: true, iva_deducible: true, validado: true },
      { base_imponible: "50", cuota_iva: "10.5", total: "60.5", deducible_pct: "50", afecto_actividad: true, iva_deducible: false, validado: false },
      { base_imponible: "40", cuota_iva: "8.4", total: "48.4", deducible_pct: "100", afecto_actividad: false, iva_deducible: true, validado: true },
    ]);
    expect(t).toEqual({ cantidad: 3, base: 190, cuota: 39.9, total: 229.9, ivaSoportado: 29.4, deducible: 125, sinValidar: 1 });
  });
});
