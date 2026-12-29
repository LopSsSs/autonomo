"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Waves } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, Input, PageHeader, Tabs } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { SoloEscritura } from "@/components/solo-escritura";
import { textoVolumen } from "@/lib/piscinas/calculos";
import { filtrarObras, listarObras } from "@/lib/piscinas/servicio";
import { ESTADOS } from "@/lib/piscinas/tipos";
import { fechaES } from "@/lib/utils";
import { Calculadora } from "./calculadora";
import { Asistente } from "./chat";
import { Cargando, useCarga } from "./comun";
import { FormObra } from "./form-obra";

type Vista = "obras" | "calculadora" | "preguntas";
export const TONO_ESTADO = { pendiente: "warn", en_curso: "info", terminada: "ok" } as const;

export function PiscinasView() {
  const sb = useSupabase();
  const router = useRouter();
  const { empresa } = useEmpresa();
  const [vista, setVista] = React.useState<Vista>("obras");
  const [texto, setTexto] = React.useState("");
  const [estado, setEstado] = React.useState<string | null>(null);
  const [nueva, setNueva] = React.useState(false);
  const { datos: obras, error } = useCarga(() => listarObras(sb, empresa.id), [sb, empresa.id]);
  const visibles = filtrarObras(obras ?? [], texto, estado);

  return (
    <div>
      <PageHeader
        title="Piscinas"
        subtitle="Montaje, filtración y equipos de sal"
        actions={<SoloEscritura><Button variant="primary" className="!py-3" icon={<Plus className="h-4 w-4" />} onClick={() => setNueva(true)}>Nueva obra</Button></SoloEscritura>}
      />
      <div className="mb-4">
        <Tabs<Vista> value={vista} onChange={setVista} items={[{ id: "obras", label: "Obras" }, { id: "calculadora", label: "Calculadora" }, { id: "preguntas", label: "Preguntas" }]} />
      </div>

      {vista === "calculadora" && <Calculadora />}
      {vista === "preguntas" && <Asistente />}
      {vista === "obras" && (!obras ? <Cargando error={error} /> : (
        <>
          <Input type="search" placeholder="Buscar por cliente, obra o dirección" aria-label="Buscar obra" value={texto} onChange={(e) => setTexto(e.target.value)} />
          <div className="my-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
            <Chip active={estado === null} onClick={() => setEstado(null)}>Todas</Chip>
            {Object.entries(ESTADOS).map(([k, v]) => <Chip key={k} active={estado === k} onClick={() => setEstado(k)}>{v}</Chip>)}
          </div>
          {visibles.length === 0 ? (
            <Card>
              <EmptyState icon={<Waves className="h-8 w-8" />} title={obras.length ? "Ninguna obra coincide" : "Aún no tienes obras"} text={obras.length ? "Prueba con otra búsqueda o estado." : "Crea la primera ficha con «Nueva obra»."} />
            </Card>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {visibles.map((o) => (
                <li key={o.id}>
                  <Link href={`/piscinas/${o.id}`} className="block">
                    <Card>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-base font-semibold">{o.nombre}</div>
                          <div className="truncate text-xs text-muted-foreground">{o.direccion ?? "Sin dirección"}</div>
                        </div>
                        <Badge tone={TONO_ESTADO[o.estado]}>{ESTADOS[o.estado]}</Badge>
                      </div>
                      <div className="num mt-2 text-sm text-muted-foreground">{fechaES(o.fecha)} · {textoVolumen(o)}</div>
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      ))}
      <FormObra abierto={nueva} obra={null} onCerrar={() => setNueva(false)} onGuardada={(o) => router.push(`/piscinas/${o.id}`)} />
    </div>
  );
}
