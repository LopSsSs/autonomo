"use client";
import { SoloEscritura } from "@/components/solo-escritura";
import * as React from "react";
import Link from "next/link";
import { Archive, Mail, Phone, Plus, Search, Users } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, ErrorBox, Input, PageHeader, Spinner, Stat } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { eur } from "@/lib/utils";
import { errMsg, traerTodo } from "@/features/panel/comun";
import { FormCliente } from "./form-cliente";
import { TIPO_TERCERO_LABEL, type Cliente360, type Tercero } from "./tipos";
import { useDebounce, useVista } from "@/lib/use-vista";
/** Lista vacía estable (una nueva en cada render invalidaría los useMemo). */const VACIO: never[] = [];

const SIN_RESUMEN: Record<string, Cliente360> = {};

type FiltroTipo = "todos" | "cliente" | "proveedor";

/** Listado de terceros con buscador, filtro por tipo y resumen de facturación por cliente. */
export function ClientesView() {
  const sb = useSupabase();
  const { empresa } = useEmpresa();
  const [q, setQ] = React.useState("");
  const qLenta = useDebounce(q, 200);
  const [tipo, setTipo] = React.useState<FiltroTipo>("todos");
  const [archivados, setArchivados] = React.useState(false);
  const [nuevo, setNuevo] = React.useState(false);

  // Caché SWR por usuario + empresa; cualquier escritura (alta/edición de cliente, facturas, cobros) la caduca.
  const vista = useVista<{ terceros: Tercero[]; resumen: Record<string, Cliente360> }>("clientes", null, async () => {
    try {
      const [ts, rs] = await Promise.all([
        traerTodo<Tercero>((d, h) => sb.from("terceros").select("*").eq("empresa_id", empresa.id).order("nombre").order("id").range(d, h)),
        traerTodo<Cliente360>((d, h) => sb.from("v_cliente_360").select("*").eq("empresa_id", empresa.id).order("tercero_id").range(d, h)),
      ]);
      const resumen = Object.fromEntries(rs.map((r) => [r.tercero_id, { ...r, facturado: Number(r.facturado), cobrado: Number(r.cobrado), pendiente: Number(r.pendiente), horas: Number(r.horas), horas_sin_facturar: Number(r.horas_sin_facturar) }]));
      return { terceros: ts, resumen };
    } catch (e) {
      throw new Error(errMsg(e));
    }
  });
  const terceros = vista.datos?.terceros ?? (vista.error ? VACIO : null);
  const resumen = vista.datos?.resumen ?? SIN_RESUMEN;
  const error = vista.error;
  const recargar = vista.recargar;

  const visibles = React.useMemo(() => {
    const txt = qLenta.trim().toLowerCase();
    return (terceros ?? [])
      .filter((t) => (archivados ? true : t.activo))
      .filter((t) => (tipo === "todos" ? true : t.tipo === tipo || t.tipo === "ambos"))
      .filter((t) => !txt || `${t.nombre} ${t.nombre_comercial ?? ""} ${t.nif ?? ""} ${t.email ?? ""} ${t.telefono ?? ""} ${t.persona_contacto ?? ""}`.toLowerCase().includes(txt));
  }, [terceros, qLenta, tipo, archivados]);

  const clientes = (terceros ?? []).filter((t) => t.activo && (t.tipo === "cliente" || t.tipo === "ambos"));
  const facturado = clientes.reduce((s, t) => s + (resumen[t.id]?.facturado ?? 0), 0);
  const pendiente = clientes.reduce((s, t) => s + Math.max(resumen[t.id]?.pendiente ?? 0, 0), 0);

  return (
    <div>
      <PageHeader
        title="Clientes"
        subtitle="Clientes y proveedores, con su facturación de un vistazo"
        actions={<SoloEscritura><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setNuevo(true)}>Nuevo contacto</Button></SoloEscritura>}
      />
      <ErrorBox message={error} />

      {!terceros && !error ? (
        <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>
      ) : terceros ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Stat label="Clientes activos" value={clientes.length} icon={<Users className="h-4 w-4" />} />
            <Stat label="Facturado (base imponible)" value={eur(facturado)} tone="acento" />
            <Stat label="Pendiente de cobro (aprox.)" value={eur(pendiente)} tone={pendiente > 0 ? "bad" : "ok"} hint="El detalle exacto está en Cobros" />
          </div>

          <div className="mb-3 relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="!pl-9" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, NIF, correo o teléfono" aria-label="Buscar contactos" />
          </div>
          <div className="mb-4 flex flex-wrap gap-2">
            <Chip active={tipo === "todos"} onClick={() => setTipo("todos")}>Todos</Chip>
            <Chip active={tipo === "cliente"} onClick={() => setTipo("cliente")}>Clientes</Chip>
            <Chip active={tipo === "proveedor"} onClick={() => setTipo("proveedor")}>Proveedores</Chip>
            <Chip active={archivados} onClick={() => setArchivados((v) => !v)}>Mostrar archivados</Chip>
          </div>

          {visibles.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Users className="h-8 w-8" />}
                title={terceros.length === 0 ? "Aún no tienes contactos" : "Sin resultados"}
                text={terceros.length === 0 ? "Añade tu primer cliente para poder facturarle." : "Prueba con otro texto o cambia los filtros."}
                action={terceros.length === 0 ? <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setNuevo(true)}>Crear cliente</Button> : undefined}
              />
            </Card>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {visibles.map((t) => {
                const r = resumen[t.id];
                return (
                  <li key={t.id}>
                    <Link href={`/clientes/${t.id}`} className="glass-card block transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-base font-semibold">{t.nombre}</div>
                          <div className="num truncate text-xs text-muted-foreground">{t.nif ?? "Sin NIF"}{t.ciudad ? ` · ${t.ciudad}` : ""}</div>
                        </div>
                        <div className="flex shrink-0 flex-wrap justify-end gap-1">
                          <Badge tone={t.tipo === "proveedor" ? "warn" : t.tipo === "ambos" ? "info" : "neutral"}>{TIPO_TERCERO_LABEL[t.tipo]}</Badge>
                          {!t.activo && <Badge tone="bad"><Archive className="mr-1 inline h-3 w-3" />Archivado</Badge>}
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {t.email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{t.email}</span>}
                        {t.telefono && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{t.telefono}</span>}
                      </div>
                      {r && (r.facturado > 0 || r.horas > 0) && (
                        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-xs">
                          <div><div className="text-muted-foreground">Facturado</div><div className="num font-medium">{eur(r.facturado)}</div></div>
                          <div><div className="text-muted-foreground">Cobrado</div><div className="num font-medium">{eur(r.cobrado)}</div></div>
                          <div><div className="text-muted-foreground">Horas</div><div className="num font-medium">{r.horas.toFixed(1).replace(".", ",")} h</div></div>
                        </div>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}

      <FormCliente abierto={nuevo} onCerrar={() => setNuevo(false)} tercero={null} onGuardado={() => void recargar()} />
    </div>
  );
}
