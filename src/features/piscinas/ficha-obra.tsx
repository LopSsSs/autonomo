"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, Pencil } from "lucide-react";
import { Badge, Button, Card, EmptyState, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SoloEscritura } from "@/components/solo-escritura";
import { errMsg } from "@/features/panel/comun";
import { horasFiltracion, num1, salKg, textoHoras, textoVolumen } from "@/lib/piscinas/calculos";
import { borrarObra, obtenerObra } from "@/lib/piscinas/servicio";
import { ESTADOS, FORMAS, type Obra } from "@/lib/piscinas/tipos";
import { fechaES } from "@/lib/utils";
import { Asistente } from "./chat";
import { BotonBorrar, Cargando, useCarga } from "./comun";
import { EstimarFoto } from "./estimar-foto";
import { Exportar } from "./exportar";
import { FormObra } from "./form-obra";
import { Galeria } from "./fotos";
import { TONO_ESTADO } from "./piscinas-view";
import { TabAverias } from "./tab-averias";
import { TabMontaje } from "./tab-montaje";
import { TabPartes } from "./tab-partes";

type Vista = "datos" | "montaje" | "partes" | "averias" | "fotos" | "preguntas";

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="num text-sm font-medium">{children}</dd>
    </div>
  );
}

function Resumen({ obra }: { obra: Obra }) {
  const sal = salKg(obra.volumen_m3, obra.sal_objetivo_gl);
  const filtro = horasFiltracion(obra.volumen_m3, obra.caudal_m3h);
  const aprox = obra.volumen_origen === "foto" ? "≈ " : "";
  return (
    <Card>
      <dl className="grid grid-cols-2 gap-3">
        <Dato etiqueta="Volumen">{textoVolumen(obra)}</Dato>
        <Dato etiqueta={`Sal para ${num1(obra.sal_objetivo_gl)} g/L`}>{sal === null ? "Faltan medidas" : `${aprox}${num1(sal)} kg`}</Dato>
        <Dato etiqueta="Filtración al día">{filtro ? `${aprox}${textoHoras(filtro.recomendadas)}` : obra.volumen_m3 === null ? "Faltan medidas" : "Falta el caudal de la bomba"}</Dato>
        <Dato etiqueta="Forma">{FORMAS[obra.forma]}{obra.tipo_vaso ? ` · ${obra.tipo_vaso}` : ""}</Dato>
        <Dato etiqueta="Medidas (L × A × P)">{[obra.largo, obra.ancho, obra.profundidad].map((x) => (x === null ? "—" : num1(x))).join(" × ")} m</Dato>
        <Dato etiqueta="Caudal bomba">{obra.caudal_m3h === null ? "—" : `${num1(obra.caudal_m3h)} m³/h`}</Dato>
      </dl>
      {obra.volumen_origen === "foto" && (
        <p className="mt-3 text-xs text-amber-200">Estimación por foto. Mide con cinta antes de comprar o echar la sal: añade primero el 80 % y comprueba la concentración.</p>
      )}
      {obra.notas && <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{obra.notas}</p>}
    </Card>
  );
}

export function FichaObra({ id }: { id: string }) {
  const sb = useSupabase();
  const router = useRouter();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [vista, setVista] = React.useState<Vista>("datos");
  const [editando, setEditando] = React.useState(false);
  const [estimando, setEstimando] = React.useState(false);
  const { datos: obra, error, recargar } = useCarga(() => obtenerObra(sb, empresa.id, id), [sb, empresa.id, id]);

  if (obra === undefined) return <Cargando error={error} />;
  if (obra === null) return <Card><EmptyState title="Esta obra no existe" action={<Link href="/piscinas" className="glass-btn">Volver a Piscinas</Link>} /></Card>;

  async function borrar(o: Obra) {
    try {
      await borrarObra(sb, o);
      toast.ok("Obra borrada");
      router.push("/piscinas");
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <div>
      <Link href="/piscinas" className="mb-3 inline-flex items-center gap-1 py-2 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" /> Obras</Link>
      <div className="mb-4 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{obra.nombre}</h1>
          <p className="text-sm text-muted-foreground">{fechaES(obra.fecha)}{obra.direccion ? ` · ${obra.direccion}` : ""}</p>
        </div>
        <Badge tone={TONO_ESTADO[obra.estado]}>{ESTADOS[obra.estado]}</Badge>
      </div>
      <div className="mb-4">
        <Tabs<Vista>
          value={vista}
          onChange={setVista}
          items={[{ id: "datos", label: "Datos" }, { id: "montaje", label: "Montaje" }, { id: "partes", label: "Partes" }, { id: "averias", label: "Averías" }, { id: "fotos", label: "Fotos" }, { id: "preguntas", label: "Preguntas" }]}
        />
      </div>

      {vista === "datos" && (
        <div className="grid gap-3">
          <Resumen obra={obra} />
          <SoloEscritura>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button className="!py-3" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditando(true)}>Editar</Button>
              <Button variant="primary" className="!py-3" icon={<Camera className="h-4 w-4" />} onClick={() => setEstimando(true)}>Calcular volumen desde foto</Button>
            </div>
          </SoloEscritura>
          <Exportar obra={obra} />
          <SoloEscritura><BotonBorrar texto="Borrar obra" onBorrar={() => borrar(obra)} /></SoloEscritura>
        </div>
      )}
      {vista === "montaje" && <TabMontaje obra={obra} onCambio={recargar} />}
      {vista === "partes" && <TabPartes obra={obra} />}
      {vista === "averias" && <TabAverias obra={obra} />}
      {vista === "fotos" && <Galeria obra={obra} />}
      {vista === "preguntas" && <Asistente obra={obra} />}

      <FormObra abierto={editando} obra={obra} onCerrar={() => setEditando(false)} onGuardada={recargar} />
      <EstimarFoto abierto={estimando} obra={obra} onCerrar={() => setEstimando(false)} onGuardado={recargar} />
    </div>
  );
}
