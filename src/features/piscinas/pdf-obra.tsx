/* PDF de la ficha de una obra. Se genera en el navegador: importar con `await import(...)`. */
import * as React from "react";
import { Document, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";
import { horasFiltracion, num1, salKg, textoHoras, textoVolumen } from "@/lib/piscinas/calculos";
import { camposDe } from "@/lib/piscinas/checklist";
import { ESTADOS, FORMAS, TIPOS_EQUIPO, type Averia, type Equipo, type Obra, type Parte, type Paso } from "@/lib/piscinas/tipos";
import { fechaES } from "@/lib/utils";

export type FichaPdf = { obra: Obra; equipos: Equipo[]; pasos: Paso[]; partes: Parte[]; averias: Averia[]; fotos: string[] };

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 9.5, fontFamily: "Helvetica", color: "#18181B", lineHeight: 1.35 },
  titulo: { fontSize: 16, fontFamily: "Helvetica-Bold", color: "#C2410C", marginBottom: 4 },
  h: { fontSize: 11, fontFamily: "Helvetica-Bold", marginTop: 12, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: "#D4D4D8" },
  fila: { marginBottom: 3 },
  fotos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  foto: { width: 250, height: 187, objectFit: "contain" },
});

const RESPUESTAS = { correcta: "sin fugas", fugas: "CON FUGAS", correctas: "válvulas bien", revisar: "revisar válvulas" };

function datosPaso(p: Paso) {
  const d = p.datos;
  return [
    d.presion_bar !== undefined && camposDe(p.clave).includes("presion") ? `${num1(d.presion_bar)} bar` : null,
    d.resultado ? RESPUESTAS[d.resultado] : null,
    d.sal_kg !== undefined ? `${num1(d.sal_kg)} kg de sal` : null,
    d.caudal_m3h !== undefined ? `${num1(d.caudal_m3h)} m³/h` : null,
    d.valvulas ? RESPUESTAS[d.valvulas] : null,
  ].filter(Boolean).join(", ");
}

function Seccion({ titulo, filas }: { titulo: string; filas: string[] }) {
  return (
    <View>
      <Text style={s.h} minPresenceAhead={30}>{titulo}</Text>
      {filas.length === 0 ? <Text>Sin registros.</Text> : filas.map((f, i) => <Text key={i} style={s.fila}>{f}</Text>)}
    </View>
  );
}

export function DocumentoObra({ obra, equipos, pasos, partes, averias, fotos }: FichaPdf) {
  const sal = salKg(obra.volumen_m3, obra.sal_objetivo_gl);
  const filtro = horasFiltracion(obra.volumen_m3, obra.caudal_m3h);
  const aprox = obra.volumen_origen === "foto" ? "aprox. " : "";
  return (
    <Document title={`Ficha de obra · ${obra.nombre}`}>
      <Page size="A4" style={s.page}>
        <Text style={s.titulo}>Ficha de obra · {obra.nombre}</Text>
        <Text>{[obra.direccion, fechaES(obra.fecha), ESTADOS[obra.estado]].filter(Boolean).join(" · ")}</Text>
        <Seccion titulo="Piscina" filas={[
          `${FORMAS[obra.forma]}${obra.tipo_vaso ? ` · ${obra.tipo_vaso}` : ""}`,
          `Medidas (largo x ancho x prof. media): ${[obra.largo, obra.ancho, obra.profundidad].map((x) => (x === null ? "-" : num1(x))).join(" x ")} m`,
          `Volumen: ${textoVolumen(obra).replace("–", " a ")}`,
          sal !== null ? `Sal para ${num1(obra.sal_objetivo_gl)} g/L: ${aprox}${num1(sal)} kg` : "",
          filtro ? `Filtración recomendada: ${aprox}${textoHoras(filtro.recomendadas)} al día` : "",
          obra.notas ? `Notas: ${obra.notas}` : "",
        ].filter(Boolean)} />
        <Seccion titulo="Equipos instalados" filas={equipos.map((e) => `${TIPOS_EQUIPO[e.tipo]}: ${[e.marca, e.modelo].filter(Boolean).join(" ") || "-"} · N.º serie ${e.numero_serie ?? "-"} · ${fechaES(e.fecha_instalacion)}`)} />
        <Seccion titulo="Checklist" filas={pasos.map((p) => `${p.completado_at ? "[X]" : "[  ]"} ${p.titulo}${p.completado_at ? ` · ${new Date(p.completado_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}` : ""}${datosPaso(p) ? ` · ${datosPaso(p)}` : ""}`)} />
        <Seccion titulo="Partes de obra" filas={partes.map((p) => `${fechaES(p.fecha)}${p.horas !== null ? ` (${num1(Number(p.horas))} h)` : ""}: ${p.trabajo}${p.materiales ? `\nMateriales: ${p.materiales}` : ""}${p.incidencias ? `\nIncidencias: ${p.incidencias}` : ""}`)} />
        <Seccion titulo="Averías" filas={averias.map((a) => `${fechaES(a.fecha)}: ${a.sintoma}\nCausa: ${a.causa ?? "-"}\nSolución: ${a.solucion ?? "-"}`)} />
        {fotos.length > 0 && (
          <View break>
            <Text style={s.h}>Fotos</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de react-pdf no admite alt */}
            <View style={s.fotos}>{fotos.map((f, i) => <Image key={i} src={f} style={s.foto} />)}</View>
          </View>
        )}
      </Page>
    </Document>
  );
}

export const generarPdfObra = (d: FichaPdf) => pdf(<DocumentoObra {...d} />).toBlob();
