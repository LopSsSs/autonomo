"use client";
import * as React from "react";
import { BellRing, CheckCircle2, Mail, MessageCircle, RefreshCw, Search, Wallet } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, ErrorBox, Input, Spinner, Stat } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { useToast } from "@/components/providers/toast-provider";
import { eur, fechaES } from "@/lib/utils";
import { errMsg, traerTodo } from "@/features/panel/comun";
import { ModalPago, type DocumentoACobrar } from "./modal-pago";
import { enlacesRecordatorio } from "./recordatorio";
import { useDebounce, useVista } from "@/lib/use-vista";
/** Lista vacía estable (una nueva en cada render invalidaría los useMemo). */const VACIO: never[] = [];

type Cobro = {
  id: string;
  numero_completo: string | null;
  tercero_id: string | null;
  receptor_nombre: string | null;
  fecha_emision: string | null;
  fecha_vencimiento: string | null;
  total: number;
  cobrado: number;
  pendiente: number;
  estado: string;
  vencida: boolean | null;
  dias_vencida: number | null;
};
type Contacto = { id: string; nombre: string; email: string | null; telefono: string | null };
const SIN_CONTACTOS: Record<string, Contacto> = {};
type Filtro = "todas" | "vencidas" | "vigentes";

/** Facturas pendientes de cobro (v_cobros_pendientes) con recordatorio en un clic y registro de cobros. */
export function Pendientes({ version, onCambio }: { version: number; onCambio: () => void }) {
  const sb = useSupabase();
  const toast = useToast();
  const { empresa } = useEmpresa();
  const [filtro, setFiltro] = React.useState<Filtro>("todas");
  const [q, setQ] = React.useState("");
  const qLenta = useDebounce(q, 200);
  const [cobrando, setCobrando] = React.useState<DocumentoACobrar | null>(null);
  const [marcando, setMarcando] = React.useState(false);

  // Caché SWR por usuario + empresa; cobrar, marcar vencidas o editar facturas la caducan solas.
  const vista = useVista<{ cobros: Cobro[]; contactos: Record<string, Contacto> }>("cobros", null, async () => {
    try {
      const [filas, terceros] = await Promise.all([
        traerTodo<Cobro>((d, h) =>
          sb.from("v_cobros_pendientes")
            .select("id,numero_completo,tercero_id,receptor_nombre,fecha_emision,fecha_vencimiento,total,cobrado,pendiente,estado,vencida,dias_vencida")
            .eq("empresa_id", empresa.id).order("fecha_vencimiento", { ascending: true, nullsFirst: false }).order("id").range(d, h),
        ),
        traerTodo<Contacto>((d, h) => sb.from("terceros").select("id,nombre,email,telefono").eq("empresa_id", empresa.id).order("id").range(d, h)),
      ]);
      return {
        cobros: filas.map((c) => ({ ...c, total: Number(c.total), cobrado: Number(c.cobrado), pendiente: Number(c.pendiente), dias_vencida: Number(c.dias_vencida ?? 0) })),
        contactos: Object.fromEntries(terceros.map((t) => [t.id, t])),
      };
    } catch (e) {
      throw new Error(errMsg(e));
    }
  });
  const cobros = vista.datos?.cobros ?? (vista.error ? VACIO : null);
  const contactos = vista.datos?.contactos ?? SIN_CONTACTOS;
  const error = vista.error;
  const { recargar } = vista;
  // El padre sube `version` tras conciliar o importar movimientos: forzar revalidación.
  const primera = React.useRef(true);
  React.useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    void recargar();
  }, [version, recargar]);

  const visibles = React.useMemo(() => {
    const txt = qLenta.trim().toLowerCase();
    return (cobros ?? [])
      .filter((c) => (filtro === "vencidas" ? c.vencida === true : filtro === "vigentes" ? c.vencida !== true : true))
      .filter((c) => !txt || `${c.numero_completo ?? ""} ${c.receptor_nombre ?? ""}`.toLowerCase().includes(txt));
  }, [cobros, filtro, qLenta]);

  const totalPend = (cobros ?? []).reduce((s, c) => s + c.pendiente, 0);
  const vencidas = (cobros ?? []).filter((c) => c.vencida === true);
  const totalVenc = vencidas.reduce((s, c) => s + c.pendiente, 0);

  const marcarVencidas = async () => {
    setMarcando(true);
    const { data, error: e } = await sb.rpc("marcar_vencidas", { p_empresa: empresa.id });
    setMarcando(false);
    if (e) return toast.error(errMsg(e));
    toast.ok(`${Number(data ?? 0)} factura${Number(data ?? 0) === 1 ? "" : "s"} marcada${Number(data ?? 0) === 1 ? "" : "s"} como vencida${Number(data ?? 0) === 1 ? "" : "s"}`);
    void recargar();
    onCambio();
  };

  if (error && !cobros) return <ErrorBox message={error} />;
  if (!cobros) return <div className="grid place-items-center py-16"><Spinner className="h-8 w-8" /></div>;

  return (
    <div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Pendiente de cobro" value={eur(totalPend)} tone={totalPend > 0 ? "acento" : "ok"} hint={`${cobros.length} factura${cobros.length === 1 ? "" : "s"}`} icon={<Wallet className="h-4 w-4" />} />
        <Stat label="Vencido" value={eur(totalVenc)} tone={totalVenc > 0 ? "bad" : "ok"} hint={`${vencidas.length} vencida${vencidas.length === 1 ? "" : "s"}`} />
        <Stat label="Por vencer" value={eur(totalPend - totalVenc)} hint={`${cobros.length - vencidas.length} en plazo`} />
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="!pl-9" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por factura o cliente" aria-label="Buscar cobros pendientes" />
        </div>
        <Button icon={<RefreshCw className="h-4 w-4" />} loading={marcando} onClick={marcarVencidas}>Actualizar vencidas</Button>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Chip active={filtro === "todas"} onClick={() => setFiltro("todas")}>Todas</Chip>
        <Chip active={filtro === "vencidas"} onClick={() => setFiltro("vencidas")}>Vencidas</Chip>
        <Chip active={filtro === "vigentes"} onClick={() => setFiltro("vigentes")}>En plazo</Chip>
      </div>
      <ErrorBox message={error} />

      {visibles.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CheckCircle2 className="h-8 w-8" />}
            title={cobros.length === 0 ? "No tienes cobros pendientes" : "Sin resultados"}
            text={cobros.length === 0 ? "Todas tus facturas emitidas están cobradas." : "Prueba con otro texto o cambia el filtro."}
          />
        </Card>
      ) : (
        <ul className="grid gap-3">
          {visibles.map((c) => {
            const t = c.tercero_id ? contactos[c.tercero_id] : undefined;
            const numero = c.numero_completo ?? "Factura";
            const enlaces = enlacesRecordatorio({
              clienteNombre: t?.nombre ?? c.receptor_nombre,
              email: t?.email ?? null,
              telefono: t?.telefono ?? null,
              numero,
              pendiente: c.pendiente,
              vencimiento: c.fecha_vencimiento,
              diasVencida: c.vencida ? (c.dias_vencida ?? 0) : 0,
              emisor: empresa.nombre_comercial || empresa.razon_social,
              iban: empresa.iban,
            });
            return (
              <li key={c.id}>
                <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="num font-medium texto-acento">{numero}</span>
                      {c.vencida ? <Badge tone="bad">Vencida hace {c.dias_vencida} d</Badge> : <Badge tone="info">En plazo</Badge>}
                      {c.cobrado > 0 && <Badge tone="warn">Cobrado {eur(c.cobrado)}</Badge>}
                    </div>
                    <div className="mt-1 truncate text-sm">{t?.nombre ?? c.receptor_nombre ?? "Sin cliente"}</div>
                    <div className="num text-xs text-muted-foreground">Emitida {fechaES(c.fecha_emision)} · vence {fechaES(c.fecha_vencimiento)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <div className="num mr-1 text-lg font-semibold">{eur(c.pendiente)}</div>
                    <a href={enlaces.mailto} className="glass-icon-btn" aria-label={`Recordatorio por correo de ${numero}`} title="Recordatorio por correo">
                      <Mail className="h-4 w-4" />
                    </a>
                    <a href={enlaces.whatsapp} target="_blank" rel="noopener noreferrer" className="glass-icon-btn" aria-label={`Recordatorio por WhatsApp de ${numero}`} title="Recordatorio por WhatsApp">
                      <MessageCircle className="h-4 w-4" />
                    </a>
                    <Button variant="primary" icon={<BellRing className="h-4 w-4" />} onClick={() => setCobrando({ id: c.id, numero, total: c.total, pendiente: c.pendiente })}>
                      Cobrar
                    </Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <ModalPago
        empresaId={empresa.id}
        doc={cobrando}
        onCerrar={() => setCobrando(null)}
        onRegistrado={() => { void recargar(); onCambio(); }}
      />
    </div>
  );
}
