import { hoyISO, r2 } from "@/lib/utils";
import { nuevaClave, numTexto, type LineaForm } from "@/features/facturacion/tipos";
import type {
  CoberturaAdicional,
  EntradaPresupuesto,
  MisionOct,
  MisionOctId,
  ResultadoDecenal,
  ResultadoOct,
  ResultadoPresupuesto,
  TarifasConfig,
} from "./tipos";

/**
 * Tarifas de fábrica extraídas de las propuestas de referencia:
 * - Seguro Decenal (CYC Brokers / MIC Insurance): tasa base 0,40 %, prima mínima 1.500 €, impuestos 8,15 %, notaría 50 €, franquicia 1 % (máx. 3.000 €).
 * - OCT (Unidad de Control Integral): Misión E 1.848 € + IVA (21 %), misiones opcionales E+, E++, E0, T2-T3, C0, S, T4, TH, PS, PE, M.
 */
export const TARIFAS_FABRICA: TarifasConfig = {
  mediadorNombre: "CYC BROKERS - Mediadores de Seguros Técnicos SL",
  mediadorCif: "B-93.495.729",
  autorizacionDgs: "J-3398",
  companiaDefecto: "MILLENNIUM (MIC INSURANCE)",
  octEntidadNombre: "UNIDAD DE CONTROL INTEGRAL, SL (UCI)",
  octEntidadCif: "B-93.456.275",
  contactoWeb: "www.ucisl.es",
  contactoTelefono: "",
  contactoEmail: "",
  logoDataUrl: null,

  tasaBasePct: 0.4,
  primaMinima: 1500,
  impuestosPct: 8.15,
  gastosTecnicos: 0,
  gastosNotariales: 50,
  franquiciaPct: 1,
  franquiciaMax: 3000,
  primerPagoPct: 30,

  octMisionEBase: 1848,
  octRecargoSinInicio: 0,
  octIvaPct: 21,
  octPreciosMisiones: {
    E_plus: 300,
    E_plus2: 450,
    E0: 450,
    T2_T3: 500,
    P: 0,
    C: 0,
    C0: 600,
    S: 0,
    T4: 0,
    TH: 100,
    PS: 100,
    PE: 90,
    M: 200,
  },
};

export const TIPOS_CONSTRUCCION = [
  "OBRA NUEVA. VIVIENDAS UNIFAMILIARES",
  "OBRA NUEVA. EDIFICIO PLURIFAMILIAR",
  "OBRA NUEVA. VIVIENDAS ADOSADAS / PAREADAS",
  "REHABILITACIÓN INTEGRAL",
  "NAVES / EDIFICACIÓN TERCIARIA",
] as const;

export function coberturasIniciales(): CoberturaAdicional[] {
  return [
    { id: "imp_cubiertas_fachadas", nombre: "Imp. Cubiertas y Fachadas", activa: false, tasaPct: 0.15 },
    { id: "recurso_contratista", nombre: "Recurso contra Contratista", activa: false, tasaPct: 0.05 },
    { id: "recurso_proyectista", nombre: "Recurso contra Proyectista", activa: false, tasaPct: 0.05 },
    { id: "recurso_direccion_obra", nombre: "Recurso contra Dirección de obra", activa: false, tasaPct: 0.05 },
    { id: "habitabilidad", nombre: "Habitabilidad", activa: false, tasaPct: 0.1 },
  ];
}

export function misionesOctIniciales(precios: Record<MisionOctId, number> = TARIFAS_FABRICA.octPreciosMisiones): MisionOct[] {
  return [
    { id: "E_plus", codigo: "E+", nombre: "Estabilidad Piscina/s", unidad: "ud", activa: false, cantidad: 1, precioUnitario: precios.E_plus },
    { id: "E_plus2", codigo: "E++", nombre: "Estabilidad. Intensificación inspecciones 100%", unidad: "fijo", activa: false, cantidad: 1, precioUnitario: precios.E_plus2 },
    { id: "E0", codigo: "E0", nombre: "Auditoría en fase Proyecto Básico", unidad: "fijo", activa: false, cantidad: 1, precioUnitario: precios.E0 },
    {
      id: "T2_T3",
      codigo: "T2-T3",
      nombre: "Impermeabilización Cubiertas y Fachadas",
      detalle: "Se requerirá plan de ensayos de puesta en servicio",
      unidad: "fijo",
      activa: false,
      cantidad: 1,
      precioUnitario: precios.T2_T3,
    },
    {
      id: "P",
      codigo: "P",
      nombre: "Bienes Pre-existentes",
      detalle: "Se requerirá cumplimiento Anejo D. CTE-SE",
      unidad: "fijo",
      activa: false,
      cantidad: 1,
      precioUnitario: precios.P,
    },
    {
      id: "C",
      codigo: "C",
      nombre: "Coordinación de Seguridad y Salud",
      unidad: "mes",
      activa: false,
      cantidad: 1,
      precioUnitario: precios.C,
    },
    { id: "C0", codigo: "C0", nombre: "Asistencia Técnica Redacción Plan / Estudio Seguridad y Salud", unidad: "fijo", activa: false, cantidad: 1, precioUnitario: precios.C0 },
    { id: "S", codigo: "S", nombre: "Mejora Técnica. Informe pericial preliminar en caso de siniestro", unidad: "fijo", activa: true, cantidad: 1, precioUnitario: precios.S },
    {
      id: "T4",
      codigo: "T4",
      nombre: "Control de Instalaciones T4. Proyecto y Ejecución",
      detalle: "Se requerirá plan de ensayos de puesta en servicio",
      unidad: "fijo",
      activa: false,
      cantidad: 1,
      precioUnitario: precios.T4,
    },
    {
      id: "TH",
      codigo: "TH",
      nombre: "Habitabilidad (incluye T2-T3). Proyecto y Ejecución",
      detalle: "Se requerirá plan de ensayos de puesta en servicio",
      unidad: "fijo",
      activa: false,
      cantidad: 1,
      precioUnitario: precios.TH,
    },
    { id: "PS", codigo: "PS", nombre: "Pruebas puesta en servicio. Instalaciones / Acústica", unidad: "ud", activa: false, cantidad: 1, precioUnitario: precios.PS },
    { id: "PE", codigo: "PE", nombre: "Prueba puesta en servicio. Impermeabilización Fachada/Cubierta", unidad: "ud", activa: false, cantidad: 1, precioUnitario: precios.PE },
    { id: "M", codigo: "M", nombre: "Monitoreo Proyecto (Project Monitoring)", unidad: "mes", activa: false, cantidad: 1, precioUnitario: precios.M },
  ];
}

export function generarReferencia(prefijo: "D" | "U", fechaIso = hoyISO()): string {
  const anio = fechaIso.slice(2, 4);
  const sufijo = String(Math.floor(1000 + Math.random() * 9000));
  return prefijo === "D" ? `D${sufijo}${anio}` : `U${sufijo}${anio}.Ver I`;
}

export function entradaInicial(tarifas: TarifasConfig = TARIFAS_FABRICA): EntradaPresupuesto {
  const fecha = hoyISO();
  return {
    modo: "combinado",
    fecha,
    validezDias: 30,
    refDecenal: generarReferencia("D", fecha),
    refOct: generarReferencia("U", fecha),
    promotor: {
      terceroId: null,
      nombre: "",
      nif: "",
      direccion: "",
      localidad: "",
      personaContacto: "",
      telefono: "",
      email: "",
    },
    obra: {
      tipoConstruccion: TIPOS_CONSTRUCCION[0],
      construccion: "VIVIENDA UNIFAMILIAR AISLADA",
      tipoControl: "con_oct_inicio",
      direccion: "",
      localidad: "",
      coordenadasGps: "",
      numViviendas: 1,
      numPlantasSobreRasante: 2,
      superficieSobreRasante: 160,
      numSotanos: 0,
      superficieBajoRasante: 0,
      sumaAsegurada: 200000,
      estudioGeotecnico: true,
      pendienteSuperior15: false,
      materialesInnovadores: false,
      compania: tarifas.companiaDefecto,
    },
    tasaBasePct: tarifas.tasaBasePct,
    primaMinima: tarifas.primaMinima,
    impuestosPct: tarifas.impuestosPct,
    gastosTecnicos: tarifas.gastosTecnicos,
    gastosNotariales: tarifas.gastosNotariales,
    franquiciaPct: tarifas.franquiciaPct,
    franquiciaMax: tarifas.franquiciaMax,
    primerPagoPct: tarifas.primerPagoPct,
    coberturas: coberturasIniciales(),
    octMisionE: tarifas.octMisionEBase,
    octRecargoSinInicio: tarifas.octRecargoSinInicio,
    octIvaPct: tarifas.octIvaPct,
    misionesOct: misionesOctIniciales(tarifas.octPreciosMisiones),
    notas: "",
  };
}

/** Caso real de los PDFs de referencia (Mungia, Bizkaia · 200.000 € · 160 m²) para pruebas rápidas. */
export function ejemploReferenciaMungia(tarifas: TarifasConfig = TARIFAS_FABRICA): EntradaPresupuesto {
  const base = entradaInicial(tarifas);
  return {
    ...base,
    refDecenal: "D185926",
    refOct: "U197626.Ver I",
    promotor: {
      terceroId: null,
      nombre: "LANONDO CONSTRUCCIONES Y REFORMAS S.L.",
      nif: "B06888010",
      direccion: "P.I. AMUNAGA, 6",
      localidad: "GERNIKA-LUMO, BIZKAIA",
      personaContacto: "EMILIA ONCIOIU",
      telefono: "600259048",
      email: "construccioneslanondo@gmail.com",
    },
    obra: {
      ...base.obra,
      tipoConstruccion: "OBRA NUEVA. VIVIENDAS UNIFAMILIARES",
      construccion: "VIVIENDA UNIFAMILIAR AISLADA",
      tipoControl: "con_oct_inicio",
      direccion: "ORTUZARRA KALEA, 15A",
      localidad: "MUNGIA, BIZKAIA",
      coordenadasGps: "43.366784104343935, -2.8251985557238286",
      numViviendas: 1,
      numPlantasSobreRasante: 2,
      superficieSobreRasante: 160,
      numSotanos: 0,
      superficieBajoRasante: 0,
      sumaAsegurada: 200000,
    },
  };
}

function nPositivo(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Calcula el desglose completo de la propuesta de Seguro Decenal. */
export function calcularDecenal(e: EntradaPresupuesto): ResultadoDecenal {
  const suma = nPositivo(e.obra.sumaAsegurada);
  const tasaBasePct = nPositivo(e.tasaBasePct);
  const tasaCoberturasPct = r2(
    e.coberturas.reduce((acc, c) => acc + (c.activa ? nPositivo(c.tasaPct) : 0), 0),
  );
  const tasaTotalPct = r2(tasaBasePct + tasaCoberturasPct);
  const primaCalculada = r2(suma * (tasaTotalPct / 100));
  const primaMinima = nPositivo(e.primaMinima);
  const aplicaPrimaMinima = primaCalculada < primaMinima;
  const primaNeta = r2(Math.max(primaMinima, primaCalculada));

  const impuestosPct = nPositivo(e.impuestosPct);
  const impuestos = r2(primaNeta * (impuestosPct / 100));
  const gastosTecnicos = r2(nPositivo(e.gastosTecnicos));
  const primaTotal = r2(primaNeta + impuestos + gastosTecnicos);
  const gastosNotariales = r2(nPositivo(e.gastosNotariales));
  const totalConNotaria = r2(primaTotal + gastosNotariales);

  const pagoFraccionado = e.obra.tipoControl === "con_oct_inicio";
  const pct1 = Math.min(100, Math.max(0, nPositivo(e.primerPagoPct)));
  const pct2 = r2(100 - pct1);

  const p1Neta = pagoFraccionado ? r2(primaNeta * (pct1 / 100)) : primaNeta;
  const p1Imp = pagoFraccionado ? r2(p1Neta * (impuestosPct / 100)) : impuestos;
  const p1Total = r2(p1Neta + p1Imp + (pagoFraccionado ? 0 : gastosTecnicos));

  const p2Neta = pagoFraccionado ? r2(primaNeta - p1Neta) : 0;
  const p2Imp = pagoFraccionado ? r2(p2Neta * (impuestosPct / 100)) : 0;
  const p2Total = pagoFraccionado ? r2(p2Neta + p2Imp + gastosTecnicos) : 0;

  return {
    tasaBasePct,
    tasaCoberturasPct,
    tasaTotalPct,
    primaCalculada,
    aplicaPrimaMinima,
    primaNeta,
    impuestos,
    gastosTecnicos,
    primaTotal,
    gastosNotariales,
    totalConNotaria,
    franquiciaPct: nPositivo(e.franquiciaPct),
    franquiciaMax: nPositivo(e.franquiciaMax),
    pagoFraccionado,
    primerPago: {
      pct: pagoFraccionado ? pct1 : 100,
      primaNeta: p1Neta,
      impuestos: p1Imp,
      primaTotal: p1Total,
    },
    segundoPago: {
      pct: pagoFraccionado ? pct2 : 0,
      primaNeta: p2Neta,
      impuestos: p2Imp,
      gastosTecnicos: pagoFraccionado ? gastosTecnicos : 0,
      primaTotal: p2Total,
      gastosNotariales,
    },
  };
}

/** Calcula el desglose completo de honorarios e hitos de pago del OCT. */
export function calcularOct(e: EntradaPresupuesto): ResultadoOct {
  const misionE = r2(nPositivo(e.octMisionE));
  const recargoSinInicio =
    e.obra.tipoControl === "sin_control_inicio" ? r2(nPositivo(e.octRecargoSinInicio)) : 0;

  const misionesExtras = e.misionesOct
    .filter((m) => m.activa)
    .map((m) => {
      const cant = m.unidad === "fijo" ? 1 : Math.max(1, Math.round(nPositivo(m.cantidad) || 1));
      const pu = r2(nPositivo(m.precioUnitario));
      return {
        id: m.id,
        codigo: m.codigo,
        nombre: m.nombre,
        unidad: m.unidad,
        cantidad: cant,
        precioUnitario: pu,
        subtotal: r2(cant * pu),
      };
    });

  const totalExtras = r2(misionesExtras.reduce((acc, m) => acc + m.subtotal, 0));
  const baseImponible = r2(misionE + recargoSinInicio + totalExtras);
  const ivaPct = nPositivo(e.octIvaPct);
  const cuotaIva = r2(baseImponible * (ivaPct / 100));
  const totalConIva = r2(baseImponible + cuotaIva);

  const b1 = r2(baseImponible / 3);
  const b2 = r2(baseImponible / 3);
  const b3 = r2(baseImponible - b1 - b2);

  const i1 = r2(b1 * (ivaPct / 100));
  const i2 = r2(b2 * (ivaPct / 100));
  const i3 = r2(cuotaIva - i1 - i2);

  const tituloPago3 =
    e.obra.tipoControl === "sin_control_inicio"
      ? "Revisión especial - Obra Empezada/Acabada - Informe (D7)"
      : "Informe final de obra - Informe (D6 / D7)";

  return {
    misionE,
    recargoSinInicio,
    misionesExtras,
    totalExtras,
    baseImponible,
    ivaPct,
    cuotaIva,
    totalConIva,
    hitosPago: [
      { numero: 1, titulo: "Aceptación - Firma Contrato", base: b1, iva: i1, total: r2(b1 + i1) },
      { numero: 2, titulo: "Definición de riesgos - Informe (D0)", base: b2, iva: i2, total: r2(b2 + i2) },
      { numero: 3, titulo: tituloPago3, base: b3, iva: i3, total: r2(b3 + i3) },
    ],
  };
}

/** Cálculo unificado según el modo elegido (combinado, solo decenal o solo OCT). */
export function calcularPresupuesto(e: EntradaPresupuesto): ResultadoPresupuesto {
  const incluyeDecenal = e.modo === "combinado" || e.modo === "decenal";
  const incluyeOct = e.modo === "combinado" || e.modo === "oct";
  const decenal = calcularDecenal(e);
  const oct = calcularOct(e);
  const totalOperacion = r2(
    (incluyeDecenal ? decenal.totalConNotaria : 0) + (incluyeOct ? oct.totalConIva : 0),
  );
  return { incluyeDecenal, incluyeOct, decenal, oct, totalOperacion };
}

/**
 * Convierte el presupuesto calculado en líneas de Facturación (`LineaForm[]`)
 * listas para guardar como borrador oficial en Supabase (`guardarBorrador`).
 * - Seguro Decenal: exento de IVA (art. 20.Uno.16 LIVA; los impuestos IPS 8,15 % van reflejados aparte o incluidos en la prima total).
 * - OCT: sujeto a IVA general (21 %).
 */
export function construirLineasFacturacion(e: EntradaPresupuesto, res: ResultadoPresupuesto): LineaForm[] {
  const lineas: LineaForm[] = [];
  const obraResumen = [e.obra.construccion, e.obra.direccion, e.obra.localidad].filter(Boolean).join(" · ");

  if (res.incluyeDecenal) {
    const cobActivas = e.coberturas.filter((c) => c.activa).map((c) => c.nombre);
    const detalleCob = cobActivas.length ? ` (+ ${cobActivas.join(", ")})` : "";
    const tasaTxt = `${res.decenal.tasaTotalPct.toFixed(2).replace(".", ",")} %`;
    lineas.push({
      key: nuevaClave(),
      producto_id: null,
      epigrafe_id: null,
      concepto: `Seguro Decenal de Daños · Ref. ${e.refDecenal || "-"} · ${obraResumen || "Obra"} · Tasa ${tasaTxt} (Prima neta ${res.decenal.primaNeta.toFixed(2)} € + Imp. ${e.impuestosPct}% ${res.decenal.impuestos.toFixed(2)} €)${detalleCob}`,
      cantidad: "1",
      precio: numTexto(res.decenal.primaTotal),
      descuento: "",
      iva: 0,
      exento: true,
      tipo_operacion: "exento",
      recargo: false,
      irpf: 0,
    });
    if (res.decenal.gastosNotariales > 0) {
      lineas.push({
        key: nuevaClave(),
        producto_id: null,
        epigrafe_id: null,
        concepto: `Gastos notariales póliza Seguro Decenal (Ref. ${e.refDecenal || "-"})`,
        cantidad: "1",
        precio: numTexto(res.decenal.gastosNotariales),
        descuento: "",
        iva: 0,
        exento: true,
        tipo_operacion: "exento",
        recargo: false,
        irpf: 0,
      });
    }
  }

  if (res.incluyeOct) {
    const ivaOct = ([21, 10, 4, 0].includes(Math.round(res.oct.ivaPct)) ? Math.round(res.oct.ivaPct) : 21) as 21 | 10 | 4 | 0;
    const basePrincipal = r2(res.oct.misionE + res.oct.recargoSinInicio);
    lineas.push({
      key: nuevaClave(),
      producto_id: null,
      epigrafe_id: null,
      concepto: `OCT · Misión E - Estabilidad de la Edificación Principal · Ref. ${e.refOct || "-"} · ${obraResumen || "Obra"}`,
      cantidad: "1",
      precio: numTexto(basePrincipal),
      descuento: "",
      iva: ivaOct,
      exento: ivaOct === 0,
      tipo_operacion: ivaOct === 0 ? "exento" : "general",
      recargo: false,
      irpf: 0,
    });
    for (const m of res.oct.misionesExtras) {
      if (m.subtotal <= 0) continue;
      lineas.push({
        key: nuevaClave(),
        producto_id: null,
        epigrafe_id: null,
        concepto: `OCT · Misión ${m.codigo} - ${m.nombre}`,
        cantidad: numTexto(m.cantidad),
        precio: numTexto(m.precioUnitario),
        descuento: "",
        iva: ivaOct,
        exento: ivaOct === 0,
        tipo_operacion: ivaOct === 0 ? "exento" : "general",
        recargo: false,
        irpf: 0,
      });
    }
  }

  return lineas;
}

/** Construye un texto estructurado de notas para adjuntar al documento en Facturación. */
export function construirNotasFacturacion(e: EntradaPresupuesto, res: ResultadoPresupuesto): string {
  const bloques: string[] = [];
  const dirObra = [e.obra.direccion, e.obra.localidad].filter(Boolean).join(", ");
  bloques.push(
    `Obra: ${e.obra.construccion} (${e.obra.tipoConstruccion})${dirObra ? ` · ${dirObra}` : ""} · Suma asegurada: ${e.obra.sumaAsegurada.toLocaleString("es-ES", { minimumFractionDigits: 2 })} € · ${e.obra.superficieSobreRasante} m² s/r.`,
  );
  if (res.incluyeDecenal) {
    bloques.push(
      `Seguro Decenal (${e.obra.compania}): Tasa ${res.decenal.tasaTotalPct.toFixed(2).replace(".", ",")} %, franquicia ${res.decenal.franquiciaPct}% (máx. ${res.decenal.franquiciaMax.toLocaleString("es-ES")} €). ` +
        (res.decenal.pagoFraccionado
          ? `Pago fraccionado: 1er pago (${res.decenal.primerPago.pct}%) ${res.decenal.primerPago.primaTotal.toFixed(2)} € y 2º pago ${res.decenal.segundoPago.primaTotal.toFixed(2)} € + ${res.decenal.gastosNotariales.toFixed(2)} € notaría.`
          : `Pago único por obra sin control desde inicio.`),
    );
  }
  if (res.incluyeOct) {
    bloques.push(
      `OCT: Pago en 3 hitos (${res.oct.hitosPago.map((h) => `${h.numero}º ${h.base.toFixed(2)} € + IVA`).join(" · ")}).`,
    );
  }
  if (e.notas.trim()) bloques.push(e.notas.trim());
  bloques.push("Oferta provisional sujeta a comprobación de la documentación técnica de la edificación.");
  return bloques.join("\n");
}
