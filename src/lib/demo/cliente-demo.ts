/**
 * Cliente Supabase FALSO para el modo demo: responde desde memoria con la misma forma { data, error, count }.
 * Soporta los filtros que usa la app (eq, neq, in, gt/gte/lt/lte, is, not is null, ilike, match), orden, límites,
 * single/maybeSingle, conteos y escrituras (insert/update/upsert/delete) que solo viven mientras la pestaña está abierta.
 */
import { crearDatosDemo, EMAIL_DEMO, EMPRESA_ID, USUARIO_ID, type Fila } from "./datos";

type Resp = { data: unknown; error: { message: string; code?: string } | null; count: number | null; status: number };
type Filtro = (f: Fila) => boolean;

const r2 = (x: number) => Math.round(x * 100) / 100;
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const esNumero = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !/^\d{4}-/.test(v) && !Number.isNaN(Number(v)));
const comparar = (a: unknown, b: unknown): number => {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (esNumero(a) && esNumero(b)) return Number(a) - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
};
const igual = (a: unknown, b: unknown) => (a === null || b === null ? a === b : String(a) === String(b));
const nuevoId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `demo-${Date.now()}-${Math.random()}`);

let tablas: Record<string, Fila[]> | null = null;
const datos = () => (tablas ??= crearDatosDemo());
const tabla = (t: string) => (datos()[t] ??= []);

/** Vistas calculadas a partir de las tablas en memoria (mismo criterio que las vistas de la base de datos). */
function vista(nombre: string): Fila[] | null {
  const hoy = new Date().toISOString().slice(0, 10);
  const cobradoDe = (docId: unknown) => r2(tabla("pagos").filter((p) => p.documento_id === docId).reduce((s, p) => s + num(p.importe), 0));
  const emitidas = () => tabla("documentos").filter((d) => (d.tipo === "factura" || d.tipo === "rectificativa") && d.emitido_at && d.estado !== "anulada");
  if (nombre === "v_cobros_pendientes") {
    return emitidas().map((d) => {
      const cobrado = cobradoDe(d.id);
      const pendiente = r2(num(d.total) - cobrado);
      const venc = typeof d.fecha_vencimiento === "string" ? d.fecha_vencimiento : null;
      const dias = venc && venc < hoy ? Math.round((Date.parse(hoy) - Date.parse(venc)) / 86_400_000) : 0;
      return { ...d, cobrado, pendiente, vencida: dias > 0, dias_vencida: dias };
    }).filter((d) => d.pendiente > 0);
  }
  if (nombre === "v_cliente_360") {
    return tabla("terceros").filter((t) => t.tipo !== "proveedor").map((t) => {
      const docs = emitidas().filter((d) => d.tercero_id === t.id);
      const facturado = r2(docs.reduce((s, d) => s + num(d.total), 0));
      const cobrado = r2(docs.reduce((s, d) => s + cobradoDe(d.id), 0));
      const regs = tabla("registros_tiempo").filter((r) => r.tercero_id === t.id);
      return {
        tercero_id: t.id, empresa_id: t.empresa_id, nombre: t.nombre, facturado, cobrado, pendiente: r2(facturado - cobrado),
        horas: regs.reduce((s, r) => s + num(r.horas), 0), horas_sin_facturar: regs.filter((r) => !r.facturado).reduce((s, r) => s + num(r.horas), 0),
      };
    });
  }
  if (nombre === "v_alerta_347") {
    const anio = String(new Date().getFullYear());
    const acum = new Map<string, Fila>();
    const sumar = (origen: string, nif: unknown, nombre: unknown, importe: number) => {
      const k = `${origen}|${String(nif ?? "")}`;
      const a = acum.get(k) ?? { empresa_id: EMPRESA_ID, origen, nif: nif ?? "", nombre, acumulado: 0, umbral: 3005.06 };
      a.acumulado = r2(num(a.acumulado) + importe);
      acum.set(k, a);
    };
    for (const d of emitidas()) if (String(d.fecha_emision).startsWith(anio)) sumar("ventas", d.receptor_nif, d.receptor_nombre, num(d.total));
    for (const g of tabla("gastos")) if (g.validado && String(g.fecha).startsWith(anio)) sumar("compras", g.proveedor_nif, g.proveedor_nombre, num(g.total));
    return [...acum.values()].map((a) => ({ ...a, supera: num(a.acumulado) > 3005.06, cerca: num(a.acumulado) > 3005.06 * 0.8 })).filter((a) => a.cerca);
  }
  return null;
}

/** Relaciones embebidas que la app pide con select(...): se añaden siempre (las columnas de más no molestan). */
function embeber(t: string, filas: Fila[]): Fila[] {
  if (t === "documentos") {
    return filas.map((d) => ({
      ...d,
      terceros: tabla("terceros").find((x) => x.id === d.tercero_id) ?? null,
      pagos: tabla("pagos").filter((p) => p.documento_id === d.id),
      documento_lineas: tabla("documento_lineas").filter((l) => l.documento_id === d.id),
    }));
  }
  if (t === "gastos") return filas.map((g) => ({ ...g, gastos_iva: tabla("gastos_iva").filter((i) => i.gasto_id === g.id) }));
  if (t === "miembros") {
    return filas.map((m) => {
      const e = tabla("empresas").find((x) => x.id === m.empresa_id);
      return { ...m, empresas: e ? { ...e, perfil_fiscal: tabla("perfil_fiscal").filter((p) => p.empresa_id === e.id) } : null };
    });
  }
  return filas;
}

class Consulta implements PromiseLike<Resp> {
  private filtros: Filtro[] = [];
  private orden: { col: string; asc: boolean }[] = [];
  private lim: number | null = null;
  private rango: [number, number] | null = null;
  private unico: "single" | "maybe" | null = null;
  private cabeza = false;
  private contar = false;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private carga: Fila | Fila[] | null = null;
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } | null = null;

  constructor(private readonly t: string) {}

  select(_c?: string, o?: { count?: string; head?: boolean }) { if (o?.count) this.contar = true; if (o?.head) this.cabeza = true; return this; }
  insert(v: Fila | Fila[]) { this.op = "insert"; this.carga = v; return this; }
  upsert(v: Fila | Fila[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) { this.op = "upsert"; this.carga = v; this.upsertOpts = o ?? null; return this; }
  update(v: Fila) { this.op = "update"; this.carga = v; return this; }
  delete() { this.op = "delete"; return this; }
  eq(c: string, v: unknown) { this.filtros.push((f) => igual(f[c], v)); return this; }
  neq(c: string, v: unknown) { this.filtros.push((f) => !igual(f[c], v)); return this; }
  in(c: string, vs: unknown[]) { this.filtros.push((f) => vs.some((v) => igual(f[c], v))); return this; }
  gt(c: string, v: unknown) { this.filtros.push((f) => f[c] != null && comparar(f[c], v) > 0); return this; }
  gte(c: string, v: unknown) { this.filtros.push((f) => f[c] != null && comparar(f[c], v) >= 0); return this; }
  lt(c: string, v: unknown) { this.filtros.push((f) => f[c] != null && comparar(f[c], v) < 0); return this; }
  lte(c: string, v: unknown) { this.filtros.push((f) => f[c] != null && comparar(f[c], v) <= 0); return this; }
  is(c: string, v: unknown) { this.filtros.push((f) => (v === null ? f[c] == null : f[c] === v)); return this; }
  not(c: string, op: string, v: unknown) {
    if (op === "is") this.filtros.push((f) => (v === null ? f[c] != null : f[c] !== v));
    else if (op === "eq") this.filtros.push((f) => !igual(f[c], v));
    return this;
  }
  ilike(c: string, patron: string) {
    const re = new RegExp(`^${patron.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, "i");
    this.filtros.push((f) => re.test(String(f[c] ?? "")));
    return this;
  }
  like(c: string, patron: string) { return this.ilike(c, patron); }
  match(o: Fila) { for (const [c, v] of Object.entries(o)) this.eq(c, v); return this; }
  // Sin efecto en demo (filtros poco usados): no restringen, pero la cadena sigue funcionando.
  or() { return this; }
  contains() { return this; }
  filter() { return this; }
  textSearch() { return this; }
  returns() { return this; }
  abortSignal() { return this; }
  throwOnError() { return this; }
  order(col: string, o?: { ascending?: boolean }) { this.orden.push({ col, asc: o?.ascending ?? true }); return this; }
  limit(n: number) { this.lim = n; return this; }
  range(d: number, h: number) { this.rango = [d, h]; return this; }
  single() { this.unico = "single"; return this; }
  maybeSingle() { this.unico = "maybe"; return this; }

  private ejecutar(): Resp {
    if (this.op === "insert" || this.op === "upsert") {
      const filas: Fila[] = (Array.isArray(this.carga) ? this.carga : [this.carga ?? {}]).map((f) => ({
        id: nuevoId(), created_at: new Date().toISOString(), ...f,
      }));
      const t = tabla(this.t);
      const colsConflicto = this.upsertOpts?.onConflict?.split(",").map((c) => c.trim()).filter(Boolean) ?? [];
      for (const f of filas) {
        const i = this.op === "upsert"
          ? t.findIndex((x) => (colsConflicto.length > 0 ? colsConflicto.every((c) => igual(x[c], f[c])) : x.id === f.id))
          : -1;
        if (i >= 0) {
          if (!this.upsertOpts?.ignoreDuplicates) t[i] = { ...t[i], ...f };
        } else {
          t.push(f);
        }
      }
      return this.cerrar(filas);
    }
    const base = vista(this.t) ?? tabla(this.t);
    const elegidas = base.filter((f) => this.filtros.every((fn) => fn(f)));
    if (this.op === "update") {
      for (const f of elegidas) Object.assign(f, this.carga ?? {}, { updated_at: new Date().toISOString() });
      return this.cerrar(elegidas);
    }
    if (this.op === "delete") {
      datos()[this.t] = tabla(this.t).filter((f) => !elegidas.includes(f));
      return this.cerrar(elegidas);
    }
    let filas = [...elegidas];
    for (const o of [...this.orden].reverse()) filas.sort((a, b) => (o.asc ? 1 : -1) * comparar(a[o.col], b[o.col]));
    const total = filas.length;
    if (this.rango) filas = filas.slice(this.rango[0], this.rango[1] + 1);
    if (this.lim !== null) filas = filas.slice(0, this.lim);
    if (this.cabeza) return { data: null, error: null, count: total, status: 200 };
    return this.cerrar(embeber(this.t, filas), this.contar ? total : null);
  }

  private cerrar(filas: Fila[], count: number | null = null): Resp {
    if (this.unico === null) return { data: filas, error: null, count, status: 200 };
    if (filas.length === 0 && this.unico === "single") return { data: null, error: { message: "No hay filas (modo demo)", code: "PGRST116" }, count, status: 406 };
    return { data: filas[0] ?? null, error: null, count, status: 200 };
  }

  then<A = Resp, B = never>(ok?: ((v: Resp) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.ejecutar()).then(ok, ko);
  }
}

/** RPC mínimas para que panel y fiscal pinten; el resto devuelve un aviso claro. */
function rpc(nombre: string, args: Fila = {}): Promise<Resp> {
  const ok = (data: unknown): Resp => ({ data, error: null, count: null, status: 200 });
  if (nombre === "modelo_303") {
    const anio = num(args.p_anio), trim = num(args.p_trim);
    const enTrim = (f: unknown) => typeof f === "string" && f.startsWith(String(anio)) && Math.floor((Number(f.slice(5, 7)) - 1) / 3) + 1 === trim;
    const rep = tabla("documentos").filter((d) => d.emitido_at && d.estado !== "anulada" && enTrim(d.fecha_emision)).reduce((s, d) => s + num(d.cuota_iva), 0);
    const sop = tabla("gastos").filter((g) => g.validado && enTrim(g.fecha)).reduce((s, g) => s + num(g.cuota_iva), 0);
    return Promise.resolve(ok([{ concepto: "resultado_303", cuota: r2(rep - sop) }]));
  }
  if (nombre === "regla_70") {
    return Promise.resolve(ok({ anio_referencia: num(args.p_anio) - 1, ingresos_profesionales: 0, ingresos_con_retencion: 0, porcentaje_anterior: 0, exento_130: false, porcentaje_actual: 100 }));
  }
  if (nombre === "retencion_sugerida") return Promise.resolve(ok(15));
  if (nombre === "vf_certificado_info") return Promise.resolve(ok(null));
  if (nombre === "camp_ya_enviados") return Promise.resolve(ok([]));
  if (nombre === "camp_generar_token") {
    return Promise.resolve(ok("camp_demo_0000111122223333444455556666777788889999aaaabbbbccccdddd"));
  }
  if (nombre === "camp_accion") {
    const campana = tabla("campanas").find((c) => igual(c.id, args.p_campana));
    const accion = String(args.p_accion ?? "");
    if (!campana) return Promise.resolve({ data: null, error: { message: "Campaña inexistente", code: "42501" }, count: null, status: 404 });
    const est = String(campana.estado ?? "");
    const nuevo =
      accion === "iniciar" && est === "borrador" ? "gate"
      : accion === "reanudar" && est === "pausada" ? (campana.gate_aprobado_at ? "en_marcha" : "gate")
      : accion === "aprobar" && est === "revision" ? "en_marcha"
      : accion === "pausar" && (est === "gate" || est === "revision" || est === "en_marcha") ? "pausada"
      : accion === "detener" && est !== "terminada" && est !== "detenida" ? "detenida"
      : null;
    if (!nuevo) {
      return Promise.resolve({ data: null, error: { message: `No se puede «${accion}» una campaña en estado «${est}»`, code: "P0001" }, count: null, status: 400 });
    }
    const ahora = new Date().toISOString();
    campana.estado = nuevo;
    campana.motivo_pausa = nuevo === "pausada" ? "Pausada a mano" : null;
    if (!campana.iniciada_at && nuevo === "gate") campana.iniciada_at = ahora;
    if (accion === "aprobar") { campana.gate_aprobado_at = ahora; campana.gate_aprobado_por = USUARIO_ID; }
    if (nuevo === "detenida") {
      campana.terminada_at = ahora;
      for (const e of tabla("campana_envios")) {
        if (igual(e.campana_id, campana.id) && e.estado === "pendiente") e.estado = "quitado";
      }
    }
    return Promise.resolve(ok(nuevo));
  }
  return Promise.resolve({ data: null, error: { message: `«${nombre}» no está disponible en el modo demo (no hay base de datos).`, code: "PGRST202" }, count: null, status: 404 });
}

const sinArchivos = { message: "Los archivos no están disponibles en el modo demo." };
const storage = {
  from: () => ({
    upload: async () => ({ data: null, error: sinArchivos }),
    download: async () => ({ data: null, error: sinArchivos }),
    remove: async () => ({ data: [], error: null }),
    createSignedUrl: async () => ({ data: null, error: sinArchivos }),
    createSignedUrls: async () => ({ data: [], error: null }),
    getPublicUrl: () => ({ data: { publicUrl: "" } }),
    list: async () => ({ data: [], error: null }),
  }),
};

const usuario = { id: USUARIO_ID, email: EMAIL_DEMO };
const auth = {
  getClaims: async () => ({ data: { claims: { sub: USUARIO_ID, email: EMAIL_DEMO } }, error: null }),
  getUser: async () => ({ data: { user: usuario }, error: null }),
  getSession: async () => ({ data: { session: null }, error: null }),
  signOut: async () => ({ error: null }),
  signInWithPassword: async () => ({ data: { user: usuario, session: null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
};

export function crearClienteDemo() {
  return { from: (t: string) => new Consulta(t), rpc, storage, auth, functions: { invoke: async () => ({ data: null, error: sinArchivos }) } };
}

/** Solo para tests: reinicia los datos en memoria. */
export function _reiniciarDemo() { tablas = null; }
