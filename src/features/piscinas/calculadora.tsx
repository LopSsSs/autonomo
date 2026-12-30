"use client";
import * as React from "react";
import { Button, Card, ErrorBox, Field, Input, Select } from "@/components/glass";
import { useEmpresa } from "@/components/providers/empresa-provider";
import { usePuedeEscribir } from "@/components/solo-escritura";
import { errMsg, numForm } from "@/features/panel/comun";
import { horasFiltracion, num1, RENOVACIONES_DIA, SAL_OBJETIVO_GL, salKg, textoHoras, volumenM3 } from "@/lib/piscinas/calculos";
import { FORMAS, type Estimacion, type Forma } from "@/lib/piscinas/tipos";
import { comprimir, ElegirFoto } from "./fotos";

const txt = (n: number) => String(n).replace(".", ",");

export function Calculadora() {
  const { empresa } = useEmpresa();
  const puede = usePuedeEscribir();
  const [forma, setForma] = React.useState<Forma>("rectangular");
  const [f, setF] = React.useState({ largo: "", ancho: "", prof: "", objetivo: txt(SAL_OBJETIVO_GL), actual: "0", caudal: "", renov: txt(RENOVACIONES_DIA) });
  const [foto, setFoto] = React.useState<Blob | null>(null);
  const [previa, setPrevia] = React.useState<string | null>(null);
  const [referencia, setReferencia] = React.useState("");
  const [est, setEst] = React.useState<Estimacion | null>(null);
  const [estimando, setEstimando] = React.useState(false);
  const [errorFoto, setErrorFoto] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!foto) return setPrevia(null);
    const url = URL.createObjectURL(foto);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  async function elegir([archivo]: File[]) {
    setErrorFoto(null);
    setEst(null);
    try {
      setFoto(await comprimir(archivo!));
    } catch (e) {
      setErrorFoto(errMsg(e));
    }
  }

  async function estimarDesdeFoto() {
    if (!foto) return setErrorFoto("Primero haz o elige una foto");
    setEstimando(true);
    setErrorFoto(null);
    try {
      const form = new FormData();
      form.set("foto", new File([foto], "piscina.jpg", { type: "image/jpeg" }));
      form.set("referencia", referencia);
      form.set("empresaId", empresa.id);
      const res = await fetch("/api/piscinas/volumen", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { estimacion?: Estimacion; error?: string };
      if (!res.ok || !json.estimacion) throw new Error(json.error ?? "No se pudo estimar");
      const e = json.estimacion;
      setEst(e);
      setForma(e.forma);
      setF((x) => ({ ...x, largo: txt(e.largo), ancho: txt(e.ancho), prof: txt(e.profundidad) }));
    } catch (e) {
      setErrorFoto(errMsg(e));
    } finally {
      setEstimando(false);
    }
  }

  const campo = (c: keyof typeof f) => ({ inputMode: "decimal" as const, value: f[c], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [c]: e.target.value })) });
  const volumen = volumenM3(forma, numForm(f.largo), numForm(f.ancho), numForm(f.prof));
  const sal = salKg(volumen, numForm(f.objetivo) ?? 0, numForm(f.actual) ?? 0);
  const filtro = horasFiltracion(volumen, numForm(f.caudal), numForm(f.renov) ?? 0);

  return (
    <div className="grid gap-3">
      {puede && (
        <Card>
          <div className="grid gap-3">
            <div>
              <h2 className="text-sm font-semibold">Calcular m³ desde foto</h2>
              <p className="text-xs text-muted-foreground">Haz o sube una foto de la piscina para estimar las medidas y los metros cúbicos de agua.</p>
            </div>
            <ElegirFoto ocupado={estimando} onFotos={elegir} />
            {previa && (
              // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
              <img src={previa} alt="Foto elegida" className="max-h-56 w-full rounded-xl object-contain" />
            )}
            <Field label="Medida de referencia (opcional)" hint="Ej.: «el lado largo mide 8 m» o «la persona mide 1,75 m».">
              <Input value={referencia} maxLength={500} onChange={(e) => setReferencia(e.target.value)} />
            </Field>
            <Button variant="primary" className="!py-3" loading={estimando} disabled={!foto} onClick={estimarDesdeFoto}>
              {est ? "Volver a estimar m³" : "Calcular m³ desde foto"}
            </Button>
            {est && (
              <div className="rounded-2xl bg-white/5 px-4 py-3" aria-live="polite">
                <div className="num text-base font-semibold">{num1(est.volumenMin)}–{num1(est.volumenMax)} m³ de agua</div>
                <div className="mt-1 text-xs text-amber-200">{est.conReferencia ? "Estimación con referencia." : "Orientativo: sin medida de referencia."}</div>
                {est.observaciones && <div className="mt-1 text-xs text-muted-foreground">{est.observaciones}</div>}
              </div>
            )}
            <ErrorBox message={errorFoto} />
          </div>
        </Card>
      )}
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
