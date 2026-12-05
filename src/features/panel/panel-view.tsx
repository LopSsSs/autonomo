"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarClock, FilePlus2, FileText, Landmark, ScanLine, Users, Wallet } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorBox, Panel, Spinner, Stat, Tabs, type Tone } from "@/components/glass";
import { puedeEscribir, useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { eur, fechaES } from "@/lib/utils";
import { useVista } from "@/lib/use-vista";
import { cargarPanel, type DatosPanel } from "./datos";
import { errMsg } from "./comun";
import { sumaPeriodo } from "./calculos";
import { GraficoMensual } from "./grafico-mensual";
import { MarcaAgua } from "./marca-agua";
import { proximosPlazos } from "@/lib/fiscal/plazos";

/** "20 abr 2026" a partir de una fecha ISO. */
const fechaCorta = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

type Periodo = "anio" | "trim";

function saludo(h: number) {
  return h < 6 ? "Buenas noches" : h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
}

const ACCESOS = [
  { href: "/facturacion/nuevo?tipo=factura", label: "Nueva factura", icon: FilePlus2, primario: true },
  { href: "/facturacion/nuevo?tipo=presupuesto", label: "Nuevo presupuesto", icon: FileText, primario: false },
  { href: "/gastos?escanear=1", label: "Escanear gasto", icon: ScanLine, primario: false },
] as const;

export default function PanelView() {
  const sb = useSupabase();
  const { empresa, perfil, rol } = useEmpresa();
  const escribir = puedeEscribir(rol);
  const autonomo = empresa.regimen === "autonomo";
  const [hoy, setHoy] = React.useState<Date | null>(null);
  const [periodo, setPeriodo] = React.useState<Periodo>("anio");

  React.useEffect(() => setHoy(new Date()), []);
  // Caché SWR: volver al panel pinta al instante el último resumen y lo revalida detrás si tiene más de 30 s.
  const vista = useVista<DatosPanel>("panel", { autonomo }, async () => {
    try {
      return await cargarPanel(sb, empresa.id, hoy ?? new Date(), autonomo);
    } catch (e) {
      throw new Error(errMsg(e));
    }
  }, hoy !== null);
  const datos = vista.datos ?? null;
  const error = vista.error;

  const nombre = autonomo
    ? (perfil?.nombre_fiscal ?? empresa.nombre_comercial ?? empresa.razon_social).split(" ")[0]
    : (empresa.nombre_comercial ?? empresa.razon_social);

  const hero = (
    <Panel className="relative overflow-hidden">
      <MarcaAgua />
      <div className="relative z-[3] max-w-xl">
        <p className="text-sm text-muted-foreground">{hoy ? saludo(hoy.getHours()) : "Hola"},</p>
        <h1 className="mt-0.5 text-3xl font-semibold sm:text-4xl">{nombre}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {hoy ? hoy.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : " "}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {ACCESOS.filter(() => escribir).map((a) => (
            <Link key={a.href} href={a.href} className={a.primario ? "glass-btn-primary" : "glass-btn"}>
              <a.icon className="h-4 w-4" />
              {a.label}
            </Link>
          ))}
        </div>
      </div>
    </Panel>
  );

  if (!hoy || (!datos && !error)) {
    return (
      <div className="space-y-5">
        {hero}
        <div className="grid place-items-center py-10"><Spinner className="h-7 w-7" /></div>
      </div>
    );
  }
  if (error || !datos) {
    return (
      <div className="space-y-5">
        {hero}
        <ErrorBox message={error ?? "No se pudo cargar el panel"} />
      </div>
    );
  }

  const nueva = datos.totalDocumentos === 0 && datos.totalGastos === 0;
  const trim = periodo === "trim" ? datos.trim : 0;
  const ingresos = sumaPeriodo(datos.ingresosMes, trim);
  const gastos = sumaPeriodo(datos.gastosMes, trim);
  const beneficio = ingresos - gastos;
  const pendiente = datos.cobros.reduce((s, c) => s + c.pendiente, 0);
  const vencidas = datos.cobros.filter((c) => c.vencida);
  const vencidasImporte = vencidas.reduce((s, c) => s + c.pendiente, 0);
  // Mismo calendario que Fiscal (con prórroga al lunes si el plazo acaba en fin de semana).
  const plazos = proximosPlazos(hoy, autonomo ? {} : { modelos: ["303", "111", "115", "390", "347"] }).slice(0, 5);
  const etiquetaPeriodo = periodo === "trim" ? `${datos.trim}T ${datos.anio}` : String(datos.anio);

  const alertas: { tono: Tone; titulo: string; texto: string; href?: string }[] = [];
  if (vencidas.length > 0) {
    alertas.push({
      tono: "bad",
      titulo: `${vencidas.length} ${vencidas.length === 1 ? "factura vencida" : "facturas vencidas"}`,
      texto: `${eur(vencidasImporte)} pendientes de cobro con el plazo superado.`,
      href: "/cobros",
    });
  }
  for (const a of datos.alertas347.slice(0, 3)) {
    alertas.push({
      tono: a.supera ? "warn" : "info",
      titulo: `Modelo 347: ${a.nombre ?? a.nif ?? "tercero sin NIF"}`,
      texto: `${a.origen === "ventas" ? "Ventas" : "Compras"} acumuladas ${eur(a.acumulado)} · ${a.supera ? "supera" : "cerca de"} el umbral de ${eur(a.umbral)}.`,
      href: "/fiscal",
    });
  }
  if (datos.alertas347.length > 3) {
    alertas.push({ tono: "info", titulo: `Y ${datos.alertas347.length - 3} alertas más del 347`, texto: "Revísalas en el módulo Fiscal.", href: "/fiscal" });
  }
  const r70 = datos.regla70;
  if (autonomo && r70 && r70.ingresos_profesionales > 0) {
    alertas.push(
      r70.exento_130
        ? {
            tono: "ok",
            titulo: "Exento del modelo 130 este año",
            texto: `El ${r70.porcentaje_anterior} % de tus ingresos profesionales de ${r70.anio_referencia} llevó retención (regla del 70 %). No tienes que presentar pagos fraccionados en ${datos.anio}.`,
            href: "/fiscal",
          }
        : {
            tono: "info",
            titulo: "Debes presentar el modelo 130",
            texto: `Solo el ${r70.porcentaje_anterior} % de tus ingresos profesionales de ${r70.anio_referencia} llevó retención (hace falta el 70 %). Este año va al ${r70.porcentaje_actual} %.`,
            href: "/fiscal",
          },
    );
  }

  return (
    <div className="space-y-5">
      {hero}
      {datos.avisos.length > 0 && (
        <div className="rounded-2xl border border-orange-300/30 bg-orange-500/10 px-4 py-3 text-sm text-orange-100">
          Algunos datos no se han podido cargar: {datos.avisos.join(" · ")}
        </div>
      )}

      {nueva ? (
        <Card>
          <EmptyState
            title="Tu panel está listo para empezar"
            text="Cuando emitas tu primera factura o registres un gasto verás aquí tus ingresos, el IVA del trimestre y lo que te deben."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {escribir && (<><Link href="/clientes" className="glass-btn"><Users className="h-4 w-4" />Crear un cliente</Link>
                <Link href="/facturacion/nuevo?tipo=factura" className="glass-btn-primary"><FilePlus2 className="h-4 w-4" />Emitir tu primera factura</Link></>)}
                <Link href="/ajustes" className="glass-btn"><Landmark className="h-4 w-4" />Completar el perfil fiscal</Link>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Resumen {etiquetaPeriodo}</h2>
            <Tabs<Periodo>
              value={periodo}
              onChange={setPeriodo}
              items={[{ id: "anio", label: `Año ${datos.anio}` }, { id: "trim", label: `${datos.trim}.º trimestre` }]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="Ingresos (base)" value={eur(ingresos)} hint="Facturas y rectificativas emitidas" tone="acento" />
            <Stat label="Gastos deducibles" value={eur(gastos)} hint="Gastos validados × % deducible" />
            <Stat
              label="Beneficio real"
              value={eur(beneficio)}
              hint="Ingresos − gastos deducibles"
              tone={beneficio < 0 ? "bad" : "ok"}
            />
            <Stat
              label={`IVA ${datos.trim}T ${datos.anio}`}
              value={datos.iva303 === null ? "—" : eur(datos.iva303)}
              hint={datos.iva303 !== null && datos.iva303 < 0 ? "A compensar o devolver (modelo 303)" : "A ingresar según el 303"}
              tone={datos.iva303 !== null && datos.iva303 < 0 ? "ok" : undefined}
            />
            <Stat label="Pendiente de cobro" value={eur(pendiente)} hint={`${datos.cobros.length} ${datos.cobros.length === 1 ? "factura" : "facturas"}`} icon={<Wallet className="h-4 w-4" />} />
            <Stat
              label="Vencidas"
              value={eur(vencidasImporte)}
              hint={vencidas.length === 0 ? "Todo al día" : `${vencidas.length} ${vencidas.length === 1 ? "factura" : "facturas"} fuera de plazo`}
              tone={vencidas.length > 0 ? "bad" : "ok"}
            />
          </div>

          <Card>
            <h2 className="mb-3 text-lg font-semibold">Ingresos y gastos por mes · {datos.anio}</h2>
            <GraficoMensual ingresos={datos.ingresosMes} gastos={datos.gastosMes} mesActual={hoy.getMonth()} />
          </Card>
        </>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <CalendarClock className="h-5 w-5 texto-acento" />
            <h2 className="text-lg font-semibold">Próximos plazos fiscales</h2>
          </div>
          {plazos.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay plazos próximos.</p>
          ) : (
            <ul className="space-y-2.5">
              {plazos.map((p) => {
                const tono: Tone = p.estado === "abierto" ? (p.diasRestantes <= 7 ? "bad" : "warn") : "info";
                const cuando = p.estado === "abierto"
                  ? p.diasRestantes === 0 ? "Termina hoy" : `Quedan ${p.diasRestantes} ${p.diasRestantes === 1 ? "día" : "días"}`
                  : `Se abre el ${fechaCorta(p.inicio)}`;
                return (
                  <li key={`${p.modelo}-${p.periodo}`} className="flex items-center gap-3">
                    <span className="glass-badge num min-w-[3.2rem] justify-center" data-tone={tono}>{p.modelo}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{p.descripcion} <span className="text-muted-foreground">· {p.periodo}</span></div>
                      <div className="text-xs text-muted-foreground">Hasta el {fechaCorta(p.fin)} · {cuando}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground">Plazos generales orientativos; con domiciliación bancaria terminan unos días antes.</p>
        </Card>

        <Card>
          <div className="mb-3 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 texto-acento" />
            <h2 className="text-lg font-semibold">Alertas</h2>
          </div>
          {alertas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin alertas: todo en orden.</p>
          ) : (
            <ul className="space-y-3">
              {alertas.map((a, i) => (
                <li key={i} className="flex items-start gap-3">
                  <Badge tone={a.tono} className="mt-0.5 shrink-0">{a.tono === "bad" ? "Urgente" : a.tono === "warn" ? "Atención" : a.tono === "ok" ? "Bien" : "Aviso"}</Badge>
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="font-medium">{a.titulo}</div>
                    <div className="text-xs text-muted-foreground">{a.texto}</div>
                  </div>
                  {a.href && (
                    <Link href={a.href} aria-label={`Ir a ${a.titulo}`} className="glass-icon-btn h-9 w-9 shrink-0"><ArrowRight className="h-4 w-4" /></Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {datos.ultimas.length > 0 && (
        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Últimas facturas</h2>
            <Link href="/facturacion" className="text-sm texto-acento hover:underline">Ver todas</Link>
          </div>
          <ul className="divide-y divide-white/10">
            {datos.ultimas.map((u) => (
              <li key={u.id}>
                <Link href={`/facturacion/${u.id}`} className="flex items-center gap-3 py-2.5 hover:opacity-90">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{u.numero_completo ?? "Sin número"} · {u.receptor_nombre ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">{fechaES(u.fecha_emision)}</div>
                  </div>
                  <Badge tone={u.estado === "pagada" ? "ok" : u.estado === "vencida" ? "bad" : u.estado === "parcialmente_pagada" ? "warn" : "info"}>
                    {u.estado.replace("_", " ")}
                  </Badge>
                  <span className="num w-24 text-right text-sm font-semibold">{eur(u.total)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex justify-center pb-2">
        <Button variant="ghost" onClick={() => setHoy(new Date())}>Actualizar datos</Button>
      </div>
    </div>
  );
}
