"use client";
import * as React from "react";
import { Card, Field, Input, Select } from "@/components/glass";
import { numForm } from "@/features/panel/comun";
import { horasFiltracion, num1, RENOVACIONES_DIA, SAL_OBJETIVO_GL, salKg, textoHoras, volumenM3 } from "@/lib/piscinas/calculos";
import { FORMAS, type Forma } from "@/lib/piscinas/tipos";

const txt = (n: number) => String(n).replace(".", ",");

export function Calculadora() {
  const [forma, setForma] = React.useState<Forma>("rectangular");
  const [f, setF] = React.useState({ largo: "", ancho: "", prof: "", objetivo: txt(SAL_OBJETIVO_GL), actual: "0", caudal: "", renov: txt(RENOVACIONES_DIA) });
  const campo = (c: keyof typeof f) => ({ inputMode: "decimal" as const, value: f[c], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [c]: e.target.value })) });
  const volumen = volumenM3(forma, numForm(f.largo), numForm(f.ancho), numForm(f.prof));
  const sal = salKg(volumen, numForm(f.objetivo) ?? 0, numForm(f.actual) ?? 0);
  const filtro = horasFiltracion(volumen, numForm(f.caudal), numForm(f.renov) ?? 0);

  return (
    <div className="grid gap-3">
      <Card>
        <div className="grid grid-cols-6 gap-3">
          <Field label="Forma" className="col-span-6"><Select value={forma} onChange={(e) => setForma(e.target.value as Forma)}>{Object.entries(FORMAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Largo (m)" className="col-span-2"><Input {...campo("largo")} /></Field>
          <Field label="Ancho (m)" className="col-span-2"><Input {...campo("ancho")} /></Field>
          <Field label="Prof. media (m)" className="col-span-2"><Input {...campo("prof")} /></Field>
          <Field label="Sal objetivo (g/L)" className="col-span-3"><Input {...campo("objetivo")} /></Field>
          <Field label="Sal actual (g/L)" className="col-span-3"><Input {...campo("actual")} /></Field>
          <Field label="Caudal bomba (m³/h)" className="col-span-3"><Input {...campo("caudal")} /></Field>
          <Field label="Renovaciones al día" className="col-span-3"><Input {...campo("renov")} /></Field>
        </div>
      </Card>
      <Card>
        <div aria-live="polite" className="num grid gap-2 text-base">
          <div>Volumen: <strong>{volumen === null ? "—" : `${num1(volumen)} m³`}</strong></div>
          <div>Sal a añadir: <strong>{sal === null ? "—" : `${num1(sal)} kg`}</strong></div>
          <div>Filtración al día: <strong>{filtro ? textoHoras(filtro.recomendadas) : "—"}</strong></div>
          {filtro && <div className="text-xs text-muted-foreground">Una renovación completa: {textoHoras(filtro.unaRenovacion)}. El caudal real suele ser menor que el de la placa de la bomba.</div>}
          {filtro?.insuficiente && <div className="text-xs text-red-300">La bomba se queda corta: ni en 24 h hace las renovaciones pedidas.</div>}
        </div>
      </Card>
    </div>
  );
}
