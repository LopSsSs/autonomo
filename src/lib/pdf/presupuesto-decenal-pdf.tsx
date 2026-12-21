/* PDF profesional de Propuesta Económica de Seguro Decenal de Daños y/o OCT.
 * Se genera en el NAVEGADOR con @react-pdf/renderer: importar de forma dinámica con `await import(...)`. */
import * as React from "react";
import { Document, Page, Text, View, Image, StyleSheet, pdf } from "@react-pdf/renderer";
import { eur, fechaES, sumarDias } from "@/lib/utils";
import type { Empresa } from "@/components/providers/empresa-provider";
import type { EntradaPresupuesto, ResultadoPresupuesto, TarifasConfig } from "@/lib/presupuestos/tipos";

const AZUL = "#1E3A5F";
const NARANJA = "#C2410C";
const GRIS = "#52525B";
const GRIS_CLARO = "#F4F4F5";
const LINEA = "#D4D4D8";
const BORDE_OSCURO = "#27272A";

const s = StyleSheet.create({
  page: { paddingTop: 30, paddingBottom: 52, paddingHorizontal: 34, fontSize: 8.5, fontFamily: "Helvetica", color: "#18181B" },
  cabeceraBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1.2,
    borderColor: BORDE_OSCURO,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  cabeceraCentro: { flex: 1, alignItems: "center" },
  logo: { width: 42, height: 42, objectFit: "contain", marginRight: 10 },
  tituloDoc: { fontSize: 10.5, fontFamily: "Helvetica-Bold", color: "#18181B", textAlign: "center" },
  subtituloDoc: { fontSize: 8.5, fontFamily: "Helvetica-Bold", color: AZUL, marginTop: 2, textAlign: "center" },
  metaDoc: { fontSize: 7.5, color: GRIS, marginTop: 1, textAlign: "center" },

  /* Ficha clave-valor (estilo propuesta Decenal) */
  ficha: { marginBottom: 12 },
  fichaFila: { flexDirection: "row", paddingVertical: 1.8 },
  fichaLbl: { width: 145, textAlign: "right", paddingRight: 8, fontFamily: "Helvetica-Bold", fontSize: 8, color: "#27272A" },
  fichaVal: { flex: 1, fontSize: 8.5 },

  /* Secciones y tablas */
  secTitulo: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#18181B",
    borderBottomWidth: 1.2,
    borderBottomColor: BORDE_OSCURO,
    paddingBottom: 2,
    marginTop: 8,
    marginBottom: 3,
  },
  tablaFila: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINEA, paddingVertical: 2.8, paddingHorizontal: 4 },
  tablaFilaDestacada: { flexDirection: "row", backgroundColor: GRIS_CLARO, borderBottomWidth: 0.8, borderBottomColor: BORDE_OSCURO, paddingVertical: 3.5, paddingHorizontal: 4 },
  colConcepto: { flex: 2.5 },
  colEstado: { flex: 1.3, textAlign: "center", color: GRIS },
  colValor: { flex: 1.2, textAlign: "right" },
  bold: { fontFamily: "Helvetica-Bold" },
  txtGris: { color: GRIS },

  /* Caja pagos fraccionados */
  pagosHead: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: BORDE_OSCURO, paddingVertical: 3, marginTop: 6 },
  pagosCol1: { flex: 1.8 },
  pagosCol2: { flex: 1.4, textAlign: "right" },
  pagosCol3: { flex: 1.4, textAlign: "right" },

  /* Resumen combinado */
  resumenGlobal: {
    marginTop: 12,
    borderWidth: 1.2,
    borderColor: NARANJA,
    backgroundColor: "#FFF7ED",
    borderRadius: 4,
    padding: 9,
  },
  resumenTitulo: { fontSize: 9.5, fontFamily: "Helvetica-Bold", color: NARANJA, marginBottom: 4 },
  resumenFila: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 1.8 },
  resumenTotal: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: NARANJA, marginTop: 4, paddingTop: 4 },

  /* OCT */
  octCaja: { borderWidth: 1, borderColor: BORDE_OSCURO, padding: 6, marginBottom: 8 },
  octGrid: { flexDirection: "row", flexWrap: "wrap" },
  octCampo: { width: "50%", paddingVertical: 2, paddingRight: 6 },
  octCampoTercios: { width: "33.33%", paddingVertical: 2, paddingRight: 6 },
  octEtq: { fontSize: 6.8, color: GRIS, textTransform: "uppercase" },
  octVal: { fontSize: 8.2, fontFamily: "Helvetica-Bold" },
  misionRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINEA, paddingVertical: 3, alignItems: "center" },
  misionCheck: { width: 18, fontFamily: "Helvetica-Bold", fontSize: 8.5, color: AZUL },
  misionCod: { width: 34, fontFamily: "Helvetica-Bold", fontSize: 8 },
  misionDesc: { flex: 1, fontSize: 8 },
  misionPrecio: { width: 78, textAlign: "right", fontFamily: "Helvetica-Bold", fontSize: 8 },

  /* Pie y firmas */
  firmaBloque: { marginTop: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  firmaCaja: { width: "44%", borderTopWidth: 0.8, borderTopColor: BORDE_OSCURO, paddingTop: 4 },
  notasLegales: { marginTop: 10, borderTopWidth: 0.8, borderTopColor: LINEA, paddingTop: 6, fontSize: 7, color: GRIS, lineHeight: 1.35 },
  piePagina: { position: "absolute", bottom: 22, left: 34, right: 34, fontSize: 7, color: GRIS, textAlign: "center" },
});

const PCT = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type PropsPdf = {
  entrada: EntradaPresupuesto;
  resultado: ResultadoPresupuesto;
  tarifas: TarifasConfig;
  empresa: Empresa;
  logo: string | null;
};

function CabeceraDecenal({ tarifas, empresa, logo }: { tarifas: TarifasConfig; empresa: Empresa; logo: string | null }) {
  const nombre = tarifas.mediadorNombre.trim() || empresa.razon_social;
  const cif = tarifas.mediadorCif.trim() || empresa.nif;
  return (
    <View style={s.cabeceraBox}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf */}
      {logo ? <Image src={logo} style={s.logo} /> : null}
      <View style={s.cabeceraCentro}>
        <Text style={s.tituloDoc}>PROPUESTA ECONÓMICA SIMPLIFICADA DE SEGURO DECENAL DE DAÑOS</Text>
        <Text style={s.subtituloDoc}>{nombre}</Text>
        <Text style={s.metaDoc}>
          {[cif ? `CIF/NIF: ${cif}` : null, tarifas.autorizacionDgs ? `Autorización DGSyFP: ${tarifas.autorizacionDgs}` : null]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
    </View>
  );
}

function CabeceraOct({ tarifas, empresa, logo }: { tarifas: TarifasConfig; empresa: Empresa; logo: string | null }) {
  const nombre = tarifas.octEntidadNombre.trim() || empresa.razon_social;
  const cif = tarifas.octEntidadCif.trim() || empresa.nif;
  return (
    <View style={s.cabeceraBox}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf */}
      {logo ? <Image src={logo} style={s.logo} /> : null}
      <View style={s.cabeceraCentro}>
        <Text style={s.tituloDoc}>PROPUESTA OCT PARA SEGURO DECENAL</Text>
        <Text style={s.subtituloDoc}>{nombre}</Text>
        <Text style={s.metaDoc}>
          {[cif ? `CIF: ${cif}` : null, tarifas.contactoWeb || null, tarifas.contactoEmail || null, tarifas.contactoTelefono || null]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
    </View>
  );
}

export function PresupuestoDecenalPdf({ entrada, resultado, tarifas, empresa, logo }: PropsPdf) {
  const { decenal, oct, incluyeDecenal, incluyeOct, totalOperacion } = resultado;
  const validoHasta = sumarDias(entrada.fecha, entrada.validezDias || 30);
  const dirObra = [entrada.obra.direccion, entrada.obra.localidad].filter(Boolean).join(", ") || "-";
  const tipoControlTxt =
    entrada.obra.tipoControl === "con_oct_inicio"
      ? "OBRA CONTROLADA DESDE EL INICIO POR OCT"
      : "OBRA EMPEZADA / SIN CONTROL DESDE EL INICIO";
  const pieEmisor = tarifas.mediadorNombre.trim() || empresa.razon_social;

  return (
    <Document
      title={`Propuesta ${entrada.modo === "oct" ? entrada.refOct : entrada.refDecenal}`}
      author={pieEmisor}
      language="es"
    >
      {incluyeDecenal ? (
        <Page size="A4" style={s.page}>
          <CabeceraDecenal tarifas={tarifas} empresa={empresa} logo={logo} />

          <View style={s.ficha}>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Fecha</Text>
              <Text style={s.fichaVal}>
                {fechaES(entrada.fecha)} (Válida hasta {fechaES(validoHasta)})
              </Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Referencia</Text>
              <Text style={[s.fichaVal, s.bold]}>{entrada.refDecenal || "-"}</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Tomador</Text>
              <Text style={[s.fichaVal, s.bold]}>
                {entrada.promotor.nombre || "-"}
                {entrada.promotor.nif ? ` (${entrada.promotor.nif})` : ""}
              </Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Asegurado</Text>
              <Text style={s.fichaVal}>El promotor así como los futuros adquirientes que se convertirán en propietarios</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Tipo de Construcción</Text>
              <Text style={s.fichaVal}>{entrada.obra.tipoConstruccion}</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Tipo de Control</Text>
              <Text style={s.fichaVal}>{tipoControlTxt}</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Construcción</Text>
              <Text style={s.fichaVal}>{entrada.obra.construccion}</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Dirección de la obra</Text>
              <Text style={s.fichaVal}>{dirObra}</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Suma Asegurada***</Text>
              <Text style={[s.fichaVal, s.bold]}>{eur(entrada.obra.sumaAsegurada)}</Text>
            </View>
            <View style={s.fichaFila}>
              <Text style={s.fichaLbl}>Compañía</Text>
              <Text style={[s.fichaVal, s.bold]}>{entrada.obra.compania || tarifas.companiaDefecto}</Text>
            </View>
          </View>

          <Text style={s.secTitulo}>Cobertura básica (Daños Estructurales)</Text>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Tasa Base</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{PCT.format(decenal.tasaBasePct)} %</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Prima mínima</Text>
            <Text style={s.colEstado}>{decenal.aplicaPrimaMinima ? "APLICADA" : ""}</Text>
            <Text style={s.colValor}>{eur(entrada.primaMinima)}</Text>
          </View>

          <Text style={s.secTitulo}>Coberturas adicionales</Text>
          {entrada.coberturas.map((c) => (
            <View key={c.id} style={s.tablaFila}>
              <Text style={s.colConcepto}>{c.nombre}</Text>
              <Text style={[s.colEstado, c.activa ? s.bold : s.txtGris]}>{c.activa ? "INCLUIDO" : "NO INCLUIDO"}</Text>
              <Text style={s.colValor}>{c.activa ? `${PCT.format(c.tasaPct)} %` : "0,00 %"}</Text>
            </View>
          ))}

          <Text style={s.secTitulo}>Cobertura solicitada y Desglose de Prima</Text>
          <View style={s.tablaFila}>
            <Text style={[s.colConcepto, s.bold]}>Tasa Total</Text>
            <Text style={s.colEstado} />
            <Text style={[s.colValor, s.bold]}>{PCT.format(decenal.tasaTotalPct)} %</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Prima neta</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{eur(decenal.primaNeta)}</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Impuestos ({PCT.format(entrada.impuestosPct)} %)</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{eur(decenal.impuestos)}</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Gastos Técnicos</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{eur(decenal.gastosTecnicos)}</Text>
          </View>
          <View style={s.tablaFilaDestacada}>
            <Text style={[s.colConcepto, s.bold]}>Prima total</Text>
            <Text style={s.colEstado} />
            <Text style={[s.colValor, s.bold]}>{eur(decenal.primaTotal)}</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Gastos notariales</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{eur(decenal.gastosNotariales)}</Text>
          </View>

          <Text style={s.secTitulo}>Franquicias</Text>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Básica (%)</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{decenal.franquiciaPct} %</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Básica Máxima</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{eur(decenal.franquiciaMax)}</Text>
          </View>

          <Text style={s.secTitulo}>Forma de pago</Text>
          {decenal.pagoFraccionado ? (
            <View>
              <View style={s.pagosHead}>
                <Text style={[s.pagosCol1, s.bold]}>Obra nueva con OCT desde inicio</Text>
                <Text style={[s.pagosCol2, s.bold]}>Primer pago ({decenal.primerPago.pct}%)</Text>
                <Text style={[s.pagosCol3, s.bold]}>Segundo pago (resto)</Text>
              </View>
              <View style={s.tablaFila}>
                <Text style={s.pagosCol1}>Prima neta</Text>
                <Text style={s.pagosCol2}>{eur(decenal.primerPago.primaNeta)}</Text>
                <Text style={s.pagosCol3}>{eur(decenal.segundoPago.primaNeta)}</Text>
              </View>
              <View style={s.tablaFila}>
                <Text style={s.pagosCol1}>Impuestos ({PCT.format(entrada.impuestosPct)} %)</Text>
                <Text style={s.pagosCol2}>{eur(decenal.primerPago.impuestos)}</Text>
                <Text style={s.pagosCol3}>{eur(decenal.segundoPago.impuestos)}</Text>
              </View>
              <View style={s.tablaFilaDestacada}>
                <Text style={[s.pagosCol1, s.bold]}>Prima total</Text>
                <Text style={[s.pagosCol2, s.bold]}>{eur(decenal.primerPago.primaTotal)}</Text>
                <Text style={[s.pagosCol3, s.bold]}>{eur(decenal.segundoPago.primaTotal)}</Text>
              </View>
              <View style={s.tablaFila}>
                <Text style={s.pagosCol1}>Gastos notariales</Text>
                <Text style={s.pagosCol2}>-</Text>
                <Text style={s.pagosCol3}>{eur(decenal.segundoPago.gastosNotariales)}</Text>
              </View>
            </View>
          ) : (
            <View style={s.tablaFilaDestacada}>
              <Text style={[s.colConcepto, s.bold]}>Pago único (obra sin control desde inicio)</Text>
              <Text style={s.colEstado} />
              <Text style={[s.colValor, s.bold]}>{eur(decenal.totalConNotaria)}</Text>
            </View>
          )}

          {incluyeOct ? (
            <View style={s.resumenGlobal} wrap={false}>
              <Text style={s.resumenTitulo}>RESUMEN GLOBAL COMBINADO (SEGURO DECENAL + OCT)</Text>
              <View style={s.resumenFila}>
                <Text>Seguro Decenal de Daños (Prima + Imp. + Notaría)</Text>
                <Text style={s.bold}>{eur(decenal.totalConNotaria)}</Text>
              </View>
              <View style={s.resumenFila}>
                <Text>Organismo de Control Técnico - OCT (Base {eur(oct.baseImponible)} + IVA {oct.ivaPct}%)</Text>
                <Text style={s.bold}>{eur(oct.totalConIva)}</Text>
              </View>
              <View style={s.resumenTotal}>
                <Text style={[s.bold, { fontSize: 10 }]}>TOTAL OPERACIÓN ESTIMADA</Text>
                <Text style={[s.bold, { fontSize: 10, color: NARANJA }]}>{eur(totalOperacion)}</Text>
              </View>
            </View>
          ) : null}

          <View style={s.firmaBloque} wrap={false}>
            <View style={s.firmaCaja}>
              <Text style={s.txtGris}>Conforme el Tomador / Promotor (Fdo.):</Text>
            </View>
            <View style={s.firmaCaja}>
              <Text style={s.txtGris}>Fecha de aceptación:</Text>
            </View>
          </View>

          <View style={s.notasLegales}>
            <Text>* Estas ofertas se entenderán como provisionales en tanto no se compruebe la documentación técnica de la edificación.</Text>
            <Text>** La formalización del encargo se realizará mediante el formato específico de la compañía y según lo detallado en dicho documento.</Text>
            <Text>
              *** La suma asegurada debe incluir el coste de ejecución por contrata, honorarios técnicos (proyecto, dirección facultativa, geotécnico y OCT), licencias e impuestos. No incluye gastos de financiación, comercialización ni valor del suelo.
            </Text>
            {entrada.notas.trim() ? <Text style={{ marginTop: 3 }}>Notas: {entrada.notas.trim()}</Text> : null}
          </View>

          <Text
            style={s.piePagina}
            render={({ pageNumber, totalPages }) => `${pieEmisor} · Ref. ${entrada.refDecenal || "-"} · Página ${pageNumber} de ${totalPages}`}
            fixed
          />
        </Page>
      ) : null}

      {incluyeOct ? (
        <Page size="A4" style={s.page}>
          <CabeceraOct tarifas={tarifas} empresa={empresa} logo={logo} />

          <Text style={s.secTitulo}>1 - Datos del Promotor (Ref. {entrada.refOct || "-"})</Text>
          <View style={s.octCaja}>
            <View style={s.octGrid}>
              <View style={s.octCampo}>
                <Text style={s.octEtq}>Nombre / Razón Social</Text>
                <Text style={s.octVal}>{entrada.promotor.nombre || "-"}</Text>
              </View>
              <View style={s.octCampo}>
                <Text style={s.octEtq}>N.I.F. / C.I.F.</Text>
                <Text style={s.octVal}>{entrada.promotor.nif || "-"}</Text>
              </View>
              <View style={s.octCampo}>
                <Text style={s.octEtq}>Dirección</Text>
                <Text style={s.octVal}>{[entrada.promotor.direccion, entrada.promotor.localidad].filter(Boolean).join(", ") || "-"}</Text>
              </View>
              <View style={s.octCampo}>
                <Text style={s.octEtq}>Contacto</Text>
                <Text style={s.octVal}>
                  {[entrada.promotor.personaContacto, entrada.promotor.telefono, entrada.promotor.email].filter(Boolean).join(" · ") || "-"}
                </Text>
              </View>
            </View>
          </View>

          <Text style={s.secTitulo}>2 - Datos de la Obra</Text>
          <View style={s.octCaja}>
            <View style={s.octGrid}>
              <View style={s.octCampo}>
                <Text style={s.octEtq}>Emplazamiento</Text>
                <Text style={s.octVal}>{dirObra}</Text>
              </View>
              <View style={s.octCampo}>
                <Text style={s.octEtq}>Coordenadas GPS</Text>
                <Text style={s.octVal}>{entrada.obra.coordenadasGps || "-"}</Text>
              </View>
              <View style={s.octCampoTercios}>
                <Text style={s.octEtq}>Tipo de obra</Text>
                <Text style={s.octVal}>{entrada.obra.construccion}</Text>
              </View>
              <View style={s.octCampoTercios}>
                <Text style={s.octEtq}>Viviendas / Plantas s/r</Text>
                <Text style={s.octVal}>
                  {entrada.obra.numViviendas} viv. · {entrada.obra.numPlantasSobreRasante} plantas
                </Text>
              </View>
              <View style={s.octCampoTercios}>
                <Text style={s.octEtq}>Superficie s/r · b/r</Text>
                <Text style={s.octVal}>
                  {entrada.obra.superficieSobreRasante} m² · {entrada.obra.superficieBajoRasante} m² ({entrada.obra.numSotanos} sót.)
                </Text>
              </View>
              <View style={s.octCampoTercios}>
                <Text style={s.octEtq}>Valoración de obra</Text>
                <Text style={s.octVal}>{eur(entrada.obra.sumaAsegurada)}</Text>
              </View>
              <View style={s.octCampoTercios}>
                <Text style={s.octEtq}>Estudio geotécnico</Text>
                <Text style={s.octVal}>{entrada.obra.estudioGeotecnico ? "SÍ" : "NO"}</Text>
              </View>
              <View style={s.octCampoTercios}>
                <Text style={s.octEtq}>Pendiente &gt; 15% / Innovadores</Text>
                <Text style={s.octVal}>
                  {entrada.obra.pendienteSuperior15 ? "SÍ" : "NO"} / {entrada.obra.materialesInnovadores ? "SÍ" : "NO"}
                </Text>
              </View>
            </View>
          </View>

          <Text style={s.secTitulo}>3 - Misiones de Control Técnico solicitadas</Text>
          <View style={s.misionRow}>
            <Text style={s.misionCheck}>[X]</Text>
            <Text style={s.misionCod}>E.</Text>
            <Text style={[s.misionDesc, s.bold]}>ESTABILIDAD DE LA EDIFICACIÓN PRINCIPAL</Text>
            <Text style={s.misionPrecio}>{eur(oct.misionE)}</Text>
          </View>
          {entrada.obra.tipoControl === "sin_control_inicio" ? (
            <View style={s.misionRow}>
              <Text style={s.misionCheck}>[X]</Text>
              <Text style={s.misionCod}>Q.</Text>
              <Text style={[s.misionDesc, s.bold]}>OBRA EMPEZADA SIN INTERVENCIÓN DE OCT</Text>
              <Text style={s.misionPrecio}>{oct.recargoSinInicio > 0 ? eur(oct.recargoSinInicio) : "Incluida"}</Text>
            </View>
          ) : null}
          {entrada.misionesOct.map((m) => {
            const sub = m.unidad === "fijo" ? m.precioUnitario : m.precioUnitario * Math.max(1, m.cantidad);
            const unidadTxt = m.unidad === "ud" ? ` (${m.cantidad} ud × ${eur(m.precioUnitario)})` : m.unidad === "mes" ? ` (${m.cantidad} mes × ${eur(m.precioUnitario)})` : "";
            return (
              <View key={m.id} style={s.misionRow}>
                <Text style={s.misionCheck}>{m.activa ? "[X]" : "[ ]"}</Text>
                <Text style={s.misionCod}>{m.codigo}.</Text>
                <Text style={[s.misionDesc, m.activa ? s.bold : s.txtGris]}>
                  {m.nombre}
                  {m.activa && unidadTxt ? unidadTxt : ""}
                </Text>
                <Text style={[s.misionPrecio, m.activa ? s.bold : s.txtGris]}>
                  {m.activa ? eur(sub) : `${eur(m.precioUnitario)}${m.unidad === "ud" ? "/ud" : m.unidad === "mes" ? "/mes" : ""}`}
                </Text>
              </View>
            );
          })}

          <Text style={s.secTitulo}>4 - Honorarios y calendario de pagos OCT</Text>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>Base imponible honorarios OCT</Text>
            <Text style={s.colEstado} />
            <Text style={[s.colValor, s.bold]}>{eur(oct.baseImponible)}</Text>
          </View>
          <View style={s.tablaFila}>
            <Text style={s.colConcepto}>IVA ({oct.ivaPct} %)</Text>
            <Text style={s.colEstado} />
            <Text style={s.colValor}>{eur(oct.cuotaIva)}</Text>
          </View>
          <View style={s.tablaFilaDestacada}>
            <Text style={[s.colConcepto, s.bold]}>TOTAL OCT (IVA incluido)</Text>
            <Text style={s.colEstado} />
            <Text style={[s.colValor, s.bold]}>{eur(oct.totalConIva)}</Text>
          </View>

          <View style={{ marginTop: 6 }}>
            {oct.hitosPago.map((h) => (
              <View key={h.numero} style={s.tablaFila}>
                <Text style={s.colConcepto}>
                  Pago {h.numero} · {h.titulo}
                </Text>
                <Text style={s.colEstado}>{eur(h.base)} + IVA</Text>
                <Text style={[s.colValor, s.bold]}>{eur(h.total)}</Text>
              </View>
            ))}
          </View>

          <View style={s.firmaBloque} wrap={false}>
            <View style={s.firmaCaja}>
              <Text style={s.txtGris}>Firma del Contratante:</Text>
            </View>
            <View style={s.firmaCaja}>
              <Text style={s.txtGris}>Fecha: {fechaES(entrada.fecha)}</Text>
            </View>
          </View>

          <Text style={s.secTitulo}>5 - Datos Bancarios (A cumplimentar por el cliente)</Text>
          <View style={s.octCaja} wrap={false}>
            <Text style={{ fontSize: 7, color: GRIS, marginBottom: 4 }}>
              Solo para cobros intermedios. Para pagos finales se deberá realizar ingreso en cuenta por parte del cliente.
            </Text>
            <View style={{ flexDirection: "row", borderTopWidth: 0.6, borderTopColor: LINEA, paddingTop: 4 }}>
              <Text style={{ flex: 1.1, fontSize: 7.5, color: GRIS }}>IBAN: __________</Text>
              <Text style={{ flex: 1, fontSize: 7.5, color: GRIS }}>ENTIDAD: ______</Text>
              <Text style={{ flex: 1, fontSize: 7.5, color: GRIS }}>OFICINA: ______</Text>
              <Text style={{ flex: 0.6, fontSize: 7.5, color: GRIS }}>D.C.: ___</Text>
              <Text style={{ flex: 1.6, fontSize: 7.5, color: GRIS }}>Nº CUENTA: ______________</Text>
            </View>
          </View>

          <View style={s.notasLegales}>
            <Text>
              ** El servicio de OCT incluye la emisión de todos los informes correspondientes. En el presente cuadro solo se indican los que contienen hitos de pago vinculados. Pago de regulación final aplicable en caso de variación en el volumen de obra construido (m²) y/o valoración final de obra (€).
            </Text>
            <Text>
              Como norma general, el coste de informes adicionales excepcionales o modificaciones será orientativamente a partir de 300,00 € (+ IVA) y las visitas extra por incidencias en obra 200,00 € (+ IVA).
            </Text>
          </View>

          <Text
            style={s.piePagina}
            render={({ pageNumber, totalPages }) =>
              `${tarifas.octEntidadNombre || empresa.razon_social} · Ref. ${entrada.refOct || "-"} · Página ${pageNumber} de ${totalPages}`
            }
            fixed
          />
        </Page>
      ) : null}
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

/** Genera el Blob PDF en el navegador con el logo personalizado o el de la app. */
export async function generarPdfPresupuestoDecenal(
  entrada: EntradaPresupuesto,
  resultado: ResultadoPresupuesto,
  tarifas: TarifasConfig,
  empresa: Empresa,
): Promise<Blob> {
  const logo = tarifas.logoDataUrl ?? (await urlADataUrl("/logo.png"));
  return pdf(
    <PresupuestoDecenalPdf entrada={entrada} resultado={resultado} tarifas={tarifas} empresa={empresa} logo={logo} />,
  ).toBlob();
}
