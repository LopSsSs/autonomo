"use client";
import * as React from "react";
import { CalendarClock, Gauge, ShieldAlert } from "lucide-react";
import { Badge, Button, EmptyState, Stat } from "@/components/glass";
import { avisosPlazos, type Plazo } from "@/lib/fiscal";
import { eur, fechaES } from "@/lib/utils";
import { Aviso, Bloque, ETIQUETA_RESULTADO, Linea, pct, Progreso, textoDias, TONO_RESULTADO } from "./comun";
import type { ResultadoFiscal } from "./calculos";

export type IdPestana = "resumen" | "303" | "130" | "ret" | "390" | "347" | "100" | "libros" | "bienes";

function CuentaAtras({ p }: { p: Plazo }) {
  const tono = p.estado === "vencido" ? "bad" : p.urgente ? "warn" : p.estado === "abierto" ? "info" : "neutral";
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-2.5 first:border-t-0 first:pt-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">Modelo {p.modelo}</Badge>
          <span className="text-sm font-medium">{p.periodo}</span>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {p.descripcion} · {p.estado === "proximo" ? `abre el ${fechaES(p.inicio)} · ` : ""}hasta el {fechaES(p.fin)}{p.finDomiciliacion ? ` · domiciliando, hasta el ${fechaES(p.finDomiciliacion)}` : ""}
        </div>
      </div>
      <Badge tone={tono}>{textoDias(p.diasRestantes)}</Badge>
    </li>
  );
}

export function TabResumen({ r, plazos, autonomo, plazosAplicables, onIr }: {
  r: ResultadoFiscal;
  plazos: Plazo[];
  autonomo: boolean;
  /** false si el ejercicio seleccionado no es el actual (la exención del 130 de los plazos no se conoce). */
  plazosAplicables: boolean;
  onIr: (p: IdPestana) => void;
}) {
  const m303 = r.modelo303;
  const m130 = r.modelo130;
  const retenciones = r.modelo111.aIngresar + r.modelo115.aIngresar;
  const a347 = r.modelo347.declarables.length;
  const proximas = r.modelo347.alertas.length;
  const aviso347 = a347 + proximas;
  const { anterior, actual } = r.regla70;
  const avisos = [...r.avisos, ...m303.avisos];
  const urgentes = avisosPlazos(plazos);

  return (
    <div className="space-y-4">
      {urgentes.length > 0 && (
        <Aviso tipo="warn">
          <strong>Plazos próximos</strong>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {urgentes.map((u) => <li key={u}>{u}</li>)}
          </ul>
        </Aviso>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={`IVA · 303 · ${r.trimestre}T`}
          value={eur(Math.abs(m303.resultado))}
          tone={m303.tipoResultado === "a_ingresar" ? "acento" : m303.tipoResultado === "a_devolver" ? "ok" : undefined}
          hint={ETIQUETA_RESULTADO[m303.tipoResultado]}
        />
        {autonomo && m130 ? (
          <Stat
            label={`IRPF · 130 · ${r.trimestre}T`}
            value={m130.exentoRegla70 ? "Exento" : eur(m130.aIngresar)}
            tone={m130.exentoRegla70 ? "ok" : m130.aIngresar > 0 ? "acento" : undefined}
            hint={m130.exentoRegla70 ? "Regla del 70 %" : "A ingresar (acumulado)"}
          />
        ) : (
          <Stat label="IRPF · 130" value="—" hint="Solo autónomos" />
        )}
        <Stat label={`Retenciones · 111/115`} value={eur(retenciones)} hint="A ingresar en el trimestre" />
        <Stat
          label="Modelo 347"
          value={a347}
          tone={a347 > 0 ? "bad" : undefined}
          hint={a347 > 0 ? `Declarables en ${r.anio}` : proximas > 0 ? `${proximas} cerca del umbral` : "Sin terceros sobre el umbral"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Bloque
          titulo="Próximos plazos"
          derecha={<CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden />}
        >
          {!plazosAplicables && <p className="text-xs text-muted-foreground">Los plazos se calculan desde la fecha de hoy, no desde el ejercicio seleccionado.</p>}
          {plazos.length === 0 ? (
            <EmptyState title="Sin plazos próximos" text="No hay presentaciones abiertas ni cercanas." />
          ) : (
            <ul>{plazos.slice(0, 7).map((p) => <CuentaAtras key={`${p.modelo}-${p.periodo}`} p={p} />)}</ul>
          )}
          <p className="text-xs text-muted-foreground">Calendario general: no contempla festivos locales, domiciliación bancaria ni prórrogas.</p>
        </Bloque>

        {autonomo ? (
          <Bloque titulo="Regla del 70 %" derecha={<Gauge className="h-4 w-4 text-muted-foreground" aria-hidden />}>
            {anterior.ingresosProfesionales > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span>Ejercicio {r.anio - 1} <span className="text-muted-foreground">(decide el {r.anio})</span></span>
                  <Badge tone={anterior.exento ? "ok" : "warn"}>{anterior.exento ? "Exento del 130" : "Debes presentar el 130"}</Badge>
                </div>
                <Progreso valor={anterior.porcentaje} marca={70} etiqueta={`Ingresos con retención en ${r.anio - 1}`} />
                <p className="text-xs text-muted-foreground">
                  {pct(anterior.porcentaje)} de {eur(anterior.ingresosProfesionales)} de ingresos profesionales llevó retención.
                  {!anterior.exento && anterior.faltaParaExencion > 0 && ` Te habrían faltado ${eur(anterior.faltaParaExencion)} más con retención.`}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Sin ingresos profesionales en {r.anio - 1}: no hay exención y el 130 es obligatorio.</p>
            )}

            <div className="space-y-1.5 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span>Ejercicio {r.anio} <span className="text-muted-foreground">(decidirá el {r.anio + 1})</span></span>
                <Badge tone={actual.ingresosProfesionales === 0 ? "neutral" : actual.exento ? "ok" : "warn"}>{pct(actual.porcentaje)}</Badge>
              </div>
              <Progreso valor={actual.porcentaje} marca={70} etiqueta={`Ingresos con retención en ${r.anio}`} />
              {actual.ingresosProfesionales > 0 && !actual.exento && (
                <Aviso tipo="warn">
                  Vas por debajo del 70 %: para quedar exento en {r.anio + 1} te faltan <strong className="num">{eur(actual.faltaParaExencion)}</strong> facturados con retención de IRPF (15 % u otro tipo).
                </Aviso>
              )}
              {actual.ingresosProfesionales > 0 && actual.exento && <p className="text-xs text-muted-foreground">Llevas el 70 % o más con retención: mantén el ritmo para estar exento el próximo año.</p>}
            </div>
          </Bloque>
        ) : (
          <Bloque titulo="Impuesto de Sociedades">
            <p className="text-sm text-muted-foreground">El pago fraccionado del IRPF (130) y la Renta (100) no aplican a sociedades. Aquí se calculan IVA, retenciones y el 347.</p>
          </Bloque>
        )}
      </div>

      {aviso347 > 0 && (
        <Aviso tipo={a347 > 0 ? "bad" : "warn"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <ShieldAlert className="mr-1.5 inline h-4 w-4 align-text-bottom" aria-hidden />
              {a347 > 0
                ? `${a347} tercero${a347 === 1 ? "" : "s"} supera${a347 === 1 ? "" : "n"} los 3.005,06 € en ${r.anio}: deberás declararlos en el 347 (febrero).`
                : `${proximas} tercero${proximas === 1 ? "" : "s"} supera${proximas === 1 ? "" : "n"} el 80 % del umbral del 347.`}
            </span>
            <Button variant="ghost" onClick={() => onIr("347")}>Ver detalle</Button>
          </div>
        </Aviso>
      )}

      {avisos.length > 0 && (
        <Bloque titulo="Avisos del cálculo">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {avisos.map((a) => <li key={a}>{a}</li>)}
          </ul>
        </Bloque>
      )}

      <Bloque titulo={`Año ${r.anio} de un vistazo`}>
        <Linea etiqueta="IVA repercutido (año)" valor={eur(r.modelo390.repercutido.total)} />
        <Linea etiqueta="IVA soportado deducible (año)" valor={eur(r.modelo390.soportado.cuota)} />
        <Linea etiqueta="Resultado anual de IVA" valor={eur(r.modelo390.resultadoAnual)} fuerte />
        {r.modelo100 && <Linea etiqueta="Renta (previsión)" valor={eur(r.modelo100.resultado)} nota={r.modelo100.resultado < 0 ? "A devolver (estimación)" : "A ingresar (estimación)"} tono={r.modelo100.resultado < 0 ? "ok" : "acento"} />}
        <div className="flex flex-wrap gap-2 pt-1">
          <Badge tone={TONO_RESULTADO[m303.tipoResultado]}>303 {ETIQUETA_RESULTADO[m303.tipoResultado].toLowerCase()}</Badge>
          <Button variant="ghost" onClick={() => onIr("303")}>Abrir 303</Button>
          {autonomo && <Button variant="ghost" onClick={() => onIr("130")}>Abrir 130</Button>}
          <Button variant="ghost" onClick={() => onIr("libros")}>Libros y exportación</Button>
        </div>
      </Bloque>
    </div>
  );
}
