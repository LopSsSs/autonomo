"use client";
/** Calcular volumen desde foto: foto + referencia → estimación con rango → corregir a mano → guardar. */
import * as React from "react";
import { Button, ErrorBox, Field, Input, Modal, Select } from "@/components/glass";
import { useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { errMsg, numForm } from "@/features/panel/comun";
import { horasFiltracion, num1, salKg, textoHoras } from "@/lib/piscinas/calculos";
import { rangoCorregido } from "@/lib/piscinas/estimacion";
import { guardarEstimacion, registrarFoto } from "@/lib/piscinas/servicio";
import { FORMAS, type Estimacion, type Forma, type Obra } from "@/lib/piscinas/tipos";
import { comprimir, ElegirFoto } from "./fotos";

const txt = (n: number) => String(n).replace(".", ",");
type Medidas = { forma: Forma; largo: string; ancho: string; profundidad: string };

export function EstimarFoto({ abierto, obra, onCerrar, onGuardado }: { abierto: boolean; obra: Obra; onCerrar: () => void; onGuardado: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const [foto, setFoto] = React.useState<Blob | null>(null);
  const [previa, setPrevia] = React.useState<string | null>(null);
  const [referencia, setReferencia] = React.useState("");
  const [est, setEst] = React.useState<Estimacion | null>(null);
  const [m, setM] = React.useState<Medidas>({ forma: "rectangular", largo: "", ancho: "", profundidad: "" });
  const [ocupado, setOcupado] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (abierto) { setFoto(null); setReferencia(""); setEst(null); setError(null); }
  }, [abierto]);
  React.useEffect(() => {
    if (!foto) return setPrevia(null);
    const url = URL.createObjectURL(foto);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  async function elegir([archivo]: File[]) {
    setError(null);
    setEst(null);
    try {
      setFoto(await comprimir(archivo!));
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function estimar() {
    if (!foto) return setError("Primero haz o elige una foto");
    setOcupado(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("foto", new File([foto], "piscina.jpg", { type: "image/jpeg" }));
      form.set("referencia", referencia);
      form.set("empresaId", obra.empresa_id);
      const res = await fetch("/api/piscinas/volumen", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { estimacion?: Estimacion; error?: string };
      if (!res.ok || !json.estimacion) throw new Error(json.error ?? "No se pudo estimar");
      const e = json.estimacion;
      setEst(e);
      setM({ forma: e.forma, largo: txt(e.largo), ancho: txt(e.ancho), profundidad: txt(e.profundidad) });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setOcupado(false);
    }
  }

  const largo = numForm(m.largo), ancho = numForm(m.ancho), prof = numForm(m.profundidad);
  const validas = !!largo && !!ancho && !!prof && largo > 0 && ancho > 0 && prof > 0 && largo <= 100 && ancho <= 100 && prof <= 10;
  const final = est && validas ? rangoCorregido(est, { forma: m.forma, largo, ancho, profundidad: prof }) : null;
  const centro = final ? (final.volumenMin + final.volumenMax) / 2 : null;
  const sal = salKg(centro, obra.sal_objetivo_gl);
  const filtro = horasFiltracion(centro, obra.caudal_m3h);

  async function guardar() {
    if (!final || !foto) return setError("Revisa las medidas");
    setOcupado(true);
    setError(null);
    try {
      await registrarFoto(sb, obra.empresa_id, obra.id, foto);
      await guardarEstimacion(sb, obra, final);
      toast.ok("Estimación guardada");
      onGuardado();
      onCerrar();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setOcupado(false);
    }
  }

  const campo = (c: "largo" | "ancho" | "profundidad") => ({ inputMode: "decimal" as const, value: m[c], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setM((x) => ({ ...x, [c]: e.target.value })) });

  return (
    <Modal open={abierto} onClose={onCerrar} title="Volumen desde foto">
      <div className="grid gap-3">
        <ElegirFoto ocupado={ocupado} onFotos={elegir} />
        {previa && (
          // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
          <img src={previa} alt="Foto elegida" className="max-h-60 w-full rounded-xl object-contain" />
        )}
        <Field label="Medida de referencia" hint="Ej.: «el lado largo mide 8 m» o «la persona mide 1,75 m».">
          <Input value={referencia} maxLength={500} onChange={(e) => setReferencia(e.target.value)} />
        </Field>
        {!referencia.trim() && <p className="text-xs text-amber-200">Sin referencia el cálculo es solo orientativo.</p>}
        <Button variant={est ? "glass" : "primary"} className="!py-3" loading={ocupado && !est} onClick={estimar} disabled={!foto}>{est ? "Volver a estimar" : "Estimar volumen"}</Button>
        {est && (
          <>
            <div className="rounded-2xl bg-white/5 px-4 py-3" aria-live="polite">
              <div className="num text-lg font-semibold">{final ? `${num1(final.volumenMin)}–${num1(final.volumenMax)} m³` : "Revisa las medidas"}</div>
              <div className="num text-xs text-muted-foreground">
                {sal !== null && `Sal ≈ ${num1(sal)} kg`}{filtro && ` · Filtración ≈ ${textoHoras(filtro.recomendadas)}/día`}
              </div>
              <div className="mt-1 text-xs text-amber-200">{est.conReferencia ? "Estimación con referencia." : "Orientativo: no se ha usado ninguna referencia."}</div>
              {est.observaciones && <div className="mt-1 text-xs text-muted-foreground">{est.observaciones}</div>}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Forma" className="col-span-3">
                <Select value={m.forma} onChange={(e) => setM((x) => ({ ...x, forma: e.target.value as Forma }))}>{Object.entries(FORMAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              </Field>
              <Field label="Largo (m)"><Input {...campo("largo")} /></Field>
              <Field label="Ancho (m)"><Input {...campo("ancho")} /></Field>
              <Field label="Prof. (m)"><Input {...campo("profundidad")} /></Field>
            </div>
            <Button variant="primary" className="!py-3" loading={ocupado} disabled={!final} onClick={guardar}>Guardar en la ficha</Button>
          </>
        )}
        <ErrorBox message={error} />
      </div>
    </Modal>
  );
}
