"use client";
import * as React from "react";
import { Badge, Button, EmptyState, Field, Input } from "@/components/glass";
import { parametrosDificilJustificacion, type DesgloseIVA, type Modelo347, type Operacion347 } from "@/lib/fiscal";
import { eur, num2 } from "@/lib/utils";
import { Aviso, Bloque, Linea, pct, Progreso, Resultado, Tabla, Td, Th } from "./comun";
import type { OrigenRETA, ResultadoFiscal } from "./calculos";

function etiquetaDificil(anio: number): string {
  const p = parametrosDificilJustificacion(anio);
  return `${p.pct} %, máx. ${p.max.toLocaleString("es-ES")} €`;
}

const TIPO_IVA = (t: number) => `${t} %`;

function TablaIva({ filas, recargo, vacio }: { filas: DesgloseIVA[]; recargo?: boolean; vacio: string }) {
  if (filas.length === 0) return <p className="text-sm text-muted-foreground">{vacio}</p>;
  return (
    <Tabla>
      <thead>
        <tr>
          <Th>Tipo</Th>
          <Th der>Base</Th>
          <Th der>Cuota</Th>
          {recargo && <Th der>Recargo equiv.</Th>}
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => (
          <tr key={f.tipo}>
            <Td>{TIPO_IVA(f.tipo)}</Td>
            <Td der>{eur(f.base)}</Td>
            <Td der>{eur(f.cuota)}</Td>
            {recargo && <Td der>{f.cuotaRecargo !== 0 ? `${eur(f.cuotaRecargo)}` : "—"}</Td>}
          </tr>
        ))}
      </tbody>
    </Tabla>
  );
}

/* ============================== 303 ============================== */

export function Tab303({ r }: { r: ResultadoFiscal }) {
  const m = r.modelo303;
  const nd = m.noDeducible;
  const esp = m.operacionesEspeciales;
  const hayEspeciales = esp.exentas + esp.noSujetas + esp.entregasIntracomunitarias + esp.inversionSujetoPasivo !== 0;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Bloque titulo="IVA repercutido (ventas)">
          <TablaIva filas={m.repercutido.porTipo} recargo vacio="Sin facturas emitidas en el trimestre." />
          <Linea etiqueta="Cuota de IVA" valor={eur(m.repercutido.cuota)} />
          <Linea etiqueta="Recargo de equivalencia" valor={eur(m.repercutido.recargo)} />
          {m.autorepercusion.cuota !== 0 && <Linea etiqueta="Autorrepercusión (ROI / inversión sujeto pasivo)" valor={eur(m.autorepercusion.cuota)} />}
          <Linea etiqueta="Total repercutido" valor={eur(m.repercutido.total)} fuerte />
        </Bloque>
        <Bloque titulo="IVA soportado deducible (compras)">
          <TablaIva filas={m.soportado.porTipo} vacio="Sin gastos con IVA deducible en el trimestre." />
          {m.autorepercusion.cuotaDeducible !== 0 && <Linea etiqueta="Deducible por autorrepercusión" valor={eur(m.autorepercusion.cuotaDeducible)} />}
          {m.soportado.cuotaBienesInversion !== 0 && <Linea etiqueta="De ello, bienes de inversión" valor={eur(m.soportado.cuotaBienesInversion)} />}
          <Linea etiqueta="Total soportado deducible" valor={eur(m.soportado.cuota)} fuerte />
        </Bloque>
      </div>

      <Bloque titulo={`Resultado del ${r.trimestre}T ${r.anio}`} derecha={<Resultado tipo={m.tipoResultado} />}>
        <Linea etiqueta="Repercutido − soportado" valor={eur(m.resultadoPrevio)} />
        {r.pendienteAnioAnterior > 0 && r.trimestre === 1 && <Linea etiqueta="Cuotas pendientes del año anterior" valor={eur(r.pendienteAnioAnterior)} />}
        <Linea etiqueta="Compensación de trimestres anteriores" valor={eur(-m.compensacionAplicada)} />
        <Linea
          etiqueta={m.tipoResultado === "a_devolver" ? "A devolver" : m.tipoResultado === "a_compensar" ? "A compensar" : "A ingresar"}
          valor={eur(Math.abs(m.resultado))}
          fuerte
          tono={m.tipoResultado === "a_ingresar" ? "acento" : m.tipoResultado === "a_devolver" ? "ok" : undefined}
        />
        {m.cuotasPendientes > 0 && <p className="text-xs text-muted-foreground">Quedan {eur(m.cuotasPendientes)} por compensar en los siguientes trimestres.</p>}
      </Bloque>

      {(nd.tickets > 0 || nd.noAfecto > 0 || nd.sinDerecho > 0 || nd.parcial > 0) && (
        <Bloque titulo="IVA que no se deduce">
          {nd.tickets > 0 && <Linea etiqueta="Tickets simplificados" valor={eur(nd.tickets)} nota="Solo la factura completa con tu NIF da derecho a deducir el IVA." />}
          {nd.noAfecto > 0 && <Linea etiqueta="Gastos no afectos a la actividad" valor={eur(nd.noAfecto)} />}
          {nd.sinDerecho > 0 && <Linea etiqueta="Sin derecho a deducción" valor={eur(nd.sinDerecho)} />}
          {nd.parcial > 0 && <Linea etiqueta="Parte no deducible por afección parcial" valor={eur(nd.parcial)} />}
        </Bloque>
      )}

      {hayEspeciales && (
        <Bloque titulo="Operaciones sin IVA repercutido">
          {esp.exentas !== 0 && <Linea etiqueta="Exentas" valor={eur(esp.exentas)} />}
          {esp.noSujetas !== 0 && <Linea etiqueta="No sujetas" valor={eur(esp.noSujetas)} />}
          {esp.entregasIntracomunitarias !== 0 && <Linea etiqueta="Entregas intracomunitarias (ROI)" valor={eur(esp.entregasIntracomunitarias)} />}
          {esp.inversionSujetoPasivo !== 0 && <Linea etiqueta="Inversión del sujeto pasivo" valor={eur(esp.inversionSujetoPasivo)} />}
        </Bloque>
      )}
    </div>
  );
}

/* ============================== 130 ============================== */

const TEXTO_RETA: Record<OrigenRETA, string> = {
  cuotas: "Cuotas registradas",
  gastos: "Gastos de la categoría «Cuota de autónomo»",
  perfil: "Estimada con la cuota mensual del perfil",
  ninguna: "Sin cuotas registradas",
};

export function Tab130({ r, pagosManual, onPagosManual }: { r: ResultadoFiscal; pagosManual: string; onPagosManual: (v: string) => void }) {
  const m = r.modelo130;
  if (!m) return <EmptyState title="El modelo 130 es solo para autónomos" text="Las sociedades no hacen pago fraccionado de IRPF." />;
  const { anterior } = r.regla70;
  return (
    <div className="space-y-4">
      {m.exentoRegla70 ? (
        <Aviso tipo="info">
          <strong>Exento de presentar el 130.</strong> En {r.anio - 1} el {pct(anterior.porcentaje)} de tus ingresos profesionales llevó retención (regla del 70 %). A continuación se muestra el importe teórico solo a modo informativo.
        </Aviso>
      ) : (
        <Aviso tipo="warn">
          Debes presentar el 130: {anterior.ingresosProfesionales > 0 ? `en ${r.anio - 1} solo el ${pct(anterior.porcentaje)} de tus ingresos profesionales llevó retención (se exige el 70 %).` : `no hay ingresos profesionales en ${r.anio - 1}, así que no hay exención.`}
        </Aviso>
      )}

      <Bloque titulo={`Pago fraccionado acumulado · ${r.trimestre}T ${r.anio}`} derecha={<Badge tone={m.exentoRegla70 ? "ok" : m.aIngresar > 0 ? "warn" : "neutral"}>{m.exentoRegla70 ? "Exento" : m.aIngresar > 0 ? "A ingresar" : "Sin pago"}</Badge>}>
        <Linea etiqueta="Ingresos íntegros (sin IVA)" valor={eur(m.ingresos)} />
        <Linea etiqueta="Gastos deducibles" valor={eur(-(m.gastosTotales - r.cuotaRETA - r.amortizaciones))} />
        <Linea etiqueta="Cuota de autónomo (Seguridad Social)" valor={eur(-r.cuotaRETA)} nota={TEXTO_RETA[r.origenRETA]} />
        <Linea etiqueta="Amortizaciones" valor={eur(-r.amortizaciones)} />
        <Linea etiqueta="Rendimiento previo" valor={eur(m.rendimientoPrevio)} fuerte />
        <Linea etiqueta={`Gastos de difícil justificación (${etiquetaDificil(m.anio)})`} valor={eur(-m.dificilJustificacion)} />
        <Linea etiqueta="Rendimiento neto" valor={eur(m.rendimientoNeto)} fuerte />
        <Linea etiqueta="20 % del rendimiento neto" valor={eur(m.cuota20)} />
        <Linea etiqueta="Retenciones soportadas en el año" valor={eur(-m.retencionesSoportadas)} />
        <Linea etiqueta="Pagos de trimestres anteriores" valor={eur(-m.pagosPrevios)} />
        <Linea
          etiqueta={m.exentoRegla70 ? "Importe teórico (no se ingresa)" : "A ingresar"}
          valor={eur(m.exentoRegla70 ? m.aIngresarTeorico : m.aIngresar)}
          fuerte
          tono={m.exentoRegla70 ? "ok" : m.aIngresar > 0 ? "acento" : undefined}
        />
        {m.arrastre > 0 && <p className="text-xs text-muted-foreground">Se arrastran {eur(m.arrastre)} a favor (no se devuelven en el 130).</p>}
      </Bloque>

      <Bloque titulo="Ajustar pagos anteriores">
        <p className="text-sm text-muted-foreground">Calculado automáticamente: <span className="num">{eur(r.pagosPrevios130)}</span>. Si ingresaste otra cantidad en trimestres anteriores, indícala aquí.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Pagos previos reales (€)" className="w-48">
            <Input inputMode="decimal" value={pagosManual} onChange={(e) => onPagosManual(e.target.value)} placeholder="Automático" />
          </Field>
          {pagosManual !== "" && <Button variant="ghost" onClick={() => onPagosManual("")}>Volver al cálculo automático</Button>}
        </div>
      </Bloque>

      {m.avisos.length > 0 && (
        <Bloque titulo="Avisos">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{m.avisos.map((a) => <li key={a}>{a}</li>)}</ul>
        </Bloque>
      )}
    </div>
  );
}

/* ============================== 111 / 115 ============================== */

export function TabRetenciones({ r }: { r: ResultadoFiscal }) {
  const m111 = r.modelo111;
  const m115 = r.modelo115;
  const nada = m111.aIngresar === 0 && m115.aIngresar === 0 && m111.trabajo.perceptores + m111.profesionales.perceptores + m115.arrendadores === 0;
  return (
    <div className="space-y-4">
      {nada && <Aviso>No hay retenciones practicadas a terceros en el {r.trimestre}T {r.anio}. Si pagas a profesionales con IRPF o alquilas un local, marca el tipo de retención al registrar el gasto.</Aviso>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Bloque titulo="Modelo 111 · Retenciones a profesionales y trabajadores" derecha={<Badge tone={m111.aIngresar > 0 ? "warn" : "neutral"}>{eur(m111.aIngresar)}</Badge>}>
          <Tabla>
            <thead><tr><Th>Concepto</Th><Th der>Perceptores</Th><Th der>Percepciones</Th><Th der>Retenciones</Th></tr></thead>
            <tbody>
              <tr><Td>Rendimientos del trabajo</Td><Td der>{m111.trabajo.perceptores}</Td><Td der>{eur(m111.trabajo.percepciones)}</Td><Td der>{eur(m111.trabajo.retenciones)}</Td></tr>
              <tr><Td>Actividades profesionales</Td><Td der>{m111.profesionales.perceptores}</Td><Td der>{eur(m111.profesionales.percepciones)}</Td><Td der>{eur(m111.profesionales.retenciones)}</Td></tr>
            </tbody>
          </Tabla>
          <Linea etiqueta="Total a ingresar" valor={eur(m111.aIngresar)} fuerte tono={m111.aIngresar > 0 ? "acento" : undefined} />
        </Bloque>
        <Bloque titulo="Modelo 115 · Retenciones por alquileres" derecha={<Badge tone={m115.aIngresar > 0 ? "warn" : "neutral"}>{eur(m115.aIngresar)}</Badge>}>
          <Linea etiqueta="Arrendadores" valor={m115.arrendadores} />
          <Linea etiqueta="Base de las retenciones" valor={eur(m115.baseRetenciones)} />
          <Linea etiqueta="Retenciones (19 %)" valor={eur(m115.retenciones)} />
          <Linea etiqueta="Total a ingresar" valor={eur(m115.aIngresar)} fuerte tono={m115.aIngresar > 0 ? "acento" : undefined} />
        </Bloque>
      </div>
    </div>
  );
}

/* ============================== 390 ============================== */

export function Tab390({ r }: { r: ResultadoFiscal }) {
  const m = r.modelo390;
  return (
    <div className="space-y-4">
      <Bloque titulo={`Resumen anual de IVA ${r.anio}`}>
        <Tabla>
          <thead><tr><Th>Trimestre</Th><Th der>Repercutido</Th><Th der>Soportado</Th><Th der>Compensado</Th><Th der>Resultado</Th><Th>Tipo</Th></tr></thead>
          <tbody>
            {m.trimestres.map((t, i) => (
              <tr key={i}>
                <Td>{i + 1}T</Td>
                <Td der>{eur(t.repercutido.total)}</Td>
                <Td der>{eur(t.soportado.cuota)}</Td>
                <Td der>{eur(t.compensacionAplicada)}</Td>
                <Td der>{eur(t.resultado)}</Td>
                <Td><Resultado tipo={t.tipoResultado} /></Td>
              </tr>
            ))}
          </tbody>
        </Tabla>
        <Linea etiqueta="Total ingresado en los 303" valor={eur(m.ingresadoTrimestres)} />
        <Linea etiqueta="Resultado anual (repercutido − soportado)" valor={eur(m.resultadoAnual)} fuerte />
        {m.pendienteCompensar > 0 && <Linea etiqueta="Pendiente de compensar tras el 4T" valor={eur(m.pendienteCompensar)} />}
        <p className="text-xs text-muted-foreground">Se asume que no hay cuotas pendientes de compensar anteriores a {r.anio - 1}.</p>
      </Bloque>
      <div className="grid gap-4 lg:grid-cols-2">
        <Bloque titulo="Desglose del IVA repercutido">
          <TablaIva filas={m.repercutido.porTipo} recargo vacio="Sin operaciones." />
        </Bloque>
        <Bloque titulo="Desglose del IVA soportado">
          <TablaIva filas={m.soportado.porTipo} vacio="Sin operaciones." />
          {m.soportado.cuotaBienesInversion > 0 && <Linea etiqueta="Bienes de inversión" valor={eur(m.soportado.cuotaBienesInversion)} />}
        </Bloque>
      </div>
      <Bloque titulo="Volumen de operaciones">
        <Linea etiqueta="Operaciones sujetas (base imponible)" valor={eur(m.repercutido.base)} />
        <Linea etiqueta="Exentas" valor={eur(m.operacionesEspeciales.exentas)} />
        <Linea etiqueta="No sujetas" valor={eur(m.operacionesEspeciales.noSujetas)} />
        <Linea etiqueta="Entregas intracomunitarias" valor={eur(m.operacionesEspeciales.entregasIntracomunitarias)} />
        <Linea etiqueta="Inversión del sujeto pasivo" valor={eur(m.operacionesEspeciales.inversionSujetoPasivo)} />
        <Linea etiqueta="Volumen total de operaciones" valor={eur(m.volumenOperaciones)} fuerte />
      </Bloque>
    </div>
  );
}

/* ============================== 347 ============================== */

function TablaOperaciones347({ filas }: { filas: Operacion347[] }) {
  return (
    <Tabla>
      <thead><tr><Th>Clave</Th><Th>NIF</Th><Th>Nombre</Th><Th der>1T</Th><Th der>2T</Th><Th der>3T</Th><Th der>4T</Th><Th der>Total</Th></tr></thead>
      <tbody>
        {filas.map((f) => (
          <tr key={`${f.clave}-${f.nif}-${f.nombre}`}>
            <Td><Badge tone="neutral" className="min-w-6 justify-center">{f.clave}</Badge></Td>
            <Td>{f.nif || "—"}</Td>
            <Td className="max-w-[16rem] truncate" >{f.nombre}</Td>
            <Td der>{eur(f.t1)}</Td><Td der>{eur(f.t2)}</Td><Td der>{eur(f.t3)}</Td><Td der>{eur(f.t4)}</Td>
            <Td der><strong>{eur(f.total)}</strong></Td>
          </tr>
        ))}
      </tbody>
    </Tabla>
  );
}

export function Tab347({ m }: { m: Modelo347 }) {
  return (
    <div className="space-y-4">
      <Aviso tipo={m.declarables.length > 0 ? "bad" : "info"}>
        {m.declarables.length > 0
          ? <><strong>{m.declarables.length} tercero{m.declarables.length === 1 ? "" : "s"} para declarar en el 347 de {m.anio}.</strong> Se presenta en febrero del año siguiente.</>
          : <>Ningún tercero alcanza el umbral de <span className="num">{eur(m.umbral)}</span> (IVA incluido) en {m.anio}.</>}
        {" "}Clave A: compras · Clave B: ventas. Se excluyen alquileres con retención (modelo 180) y operaciones intracomunitarias (349).
      </Aviso>

      {m.declarables.length > 0 && <Bloque titulo="Terceros declarables"><TablaOperaciones347 filas={m.declarables} /></Bloque>}

      {m.alertas.length > 0 && (
        <Bloque titulo="Cerca del umbral (alerta preventiva)">
          <ul className="space-y-3">
            {m.alertas.map((a) => (
              <li key={`${a.clave}-${a.nif}-${a.nombre}`} className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span><Badge tone="neutral">{a.clave}</Badge> <strong>{a.nombre}</strong> <span className="text-muted-foreground">{a.nif}</span></span>
                  <span className="num">{eur(a.total)} <span className="text-muted-foreground">de {eur(m.umbral)}</span></span>
                </div>
                <Progreso valor={(a.total / m.umbral) * 100} marca={100} etiqueta={`${a.nombre} frente al umbral del 347`} />
              </li>
            ))}
          </ul>
        </Bloque>
      )}

      {m.sinNif.length > 0 && (
        <Bloque titulo="Superan el umbral pero no tienen NIF">
          <Aviso tipo="warn">Añade el NIF al cliente o proveedor para poder declararlos.</Aviso>
          <TablaOperaciones347 filas={m.sinNif} />
        </Bloque>
      )}

      {m.declarables.length + m.alertas.length + m.sinNif.length === 0 && <EmptyState title="Sin terceros relevantes" text={`Ninguna operación acumulada se acerca a ${eur(m.umbral)} este año.`} />}
    </div>
  );
}

/* ============================== 100 ============================== */

export function Tab100({ r }: { r: ResultadoFiscal }) {
  const m = r.modelo100;
  if (!m) return <EmptyState title="La Renta (modelo 100) es solo para autónomos" text="Las sociedades tributan por el Impuesto de Sociedades." />;
  return (
    <div className="space-y-4">
      <Aviso tipo="warn"><strong>Previsión orientativa.</strong> {m.avisos.join(" ")}</Aviso>
      <Bloque titulo={`Estimación de la Renta ${r.anio} (actividad económica)`} derecha={<Badge tone={m.resultado < 0 ? "ok" : "warn"}>{m.resultado < 0 ? "A devolver" : "A ingresar"}</Badge>}>
        <Linea etiqueta="Ingresos" valor={eur(m.ingresos)} />
        <Linea etiqueta="Gastos, cuota de autónomo y amortizaciones" valor={eur(-m.gastosTotales)} />
        <Linea etiqueta="Rendimiento previo" valor={eur(m.rendimientoPrevio)} fuerte />
        <Linea etiqueta={`Difícil justificación (${etiquetaDificil(m.anio)})`} valor={eur(-m.dificilJustificacion)} />
        <Linea etiqueta="Rendimiento neto / base liquidable" valor={eur(m.baseLiquidable)} fuerte />
        <Linea etiqueta="Cuota estatal (tras mínimo personal)" valor={eur(m.cuotaEstatal)} />
        <Linea etiqueta="Cuota autonómica (escala supletoria)" valor={eur(m.cuotaAutonomica)} />
        <Linea etiqueta="Cuota íntegra" valor={eur(m.cuotaIntegra)} fuerte />
        <Linea etiqueta="Retenciones soportadas" valor={eur(-m.retenciones)} />
        <Linea etiqueta="Pagos fraccionados (130)" valor={eur(-m.pagosFraccionados)} />
        <Linea etiqueta={m.resultado < 0 ? "A devolver" : "A ingresar"} valor={eur(Math.abs(m.resultado))} fuerte tono={m.resultado < 0 ? "ok" : "acento"} />
        <p className="text-xs text-muted-foreground">Tipo medio efectivo: {num2(m.tipoMedio)} %. No incluye otras rentas, deducciones ni circunstancias familiares.</p>
      </Bloque>
    </div>
  );
}
