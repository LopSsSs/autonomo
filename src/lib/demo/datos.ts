/**
 * Datos de EJEMPLO del modo demo (en memoria, nunca se guardan en Supabase). Nombres y NIF inventados.
 * Se generan respecto al año en curso para que panel, fiscal y cobros tengan contenido.
 */
export type Fila = Record<string, unknown>;

export const EMPRESA_ID = "00000000-0000-4000-8000-0000000000e1";
export const USUARIO_ID = "00000000-0000-4000-8000-0000000000a1";
export const EMAIL_DEMO = "demo@autonomo.local";

const id = (pref: string, n: number) => `00000000-0000-4000-8000-${pref}${String(n).padStart(12 - pref.length, "0")}`;
const r2 = (x: number) => Math.round(x * 100) / 100;
const fecha = (anio: number, mes: number, dia: number) => `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;

export function crearDatosDemo(hoy = new Date()): Record<string, Fila[]> {
  const anio = hoy.getFullYear();
  const mesActual = hoy.getMonth() + 1;
  const creado = `${fecha(anio, 1, 1)}T09:00:00Z`;

  const empresa: Fila = {
    id: EMPRESA_ID, nif: "00000000T", razon_social: "Laura Demo Martín", nombre_comercial: "Estudio Demo",
    direccion: "Calle Ejemplo 1", cp: "29001", ciudad: "Málaga", provincia: "Málaga", email: EMAIL_DEMO, telefono: "600000000",
    iban: null, logo_path: null, regimen: "autonomo", recargo_equivalencia: false, irpf_defecto: 15, created_at: creado,
  };
  const perfil: Fila = {
    empresa_id: EMPRESA_ID, nombre_fiscal: "Laura Demo Martín", nif: "00000000T", domicilio_fiscal: "Calle Ejemplo 1, Málaga", iban: null,
    regimen_ss: "reta", tarifa_plana: false, base_cotizacion: 1000, cuota_mensual_reta: 294,
    fecha_alta_censal: `${anio - 3}-03-01`, fecha_alta_actividad: `${anio - 3}-03-01`,
    estimacion_irpf: "directa_simplificada", regimen_iva: "general", gastos_dificil_justificacion: true,
  };

  const clientes = ["Diseños Atlántico S.L.", "Café La Plaza", "Consultora Horizonte S.L.", "Clínica Dental Sonrisa", "Asociación Vecinal Centro"];
  const proveedores = ["Papelería Central", "Hosting Rápido S.L."];
  const terceros: Fila[] = [...clientes.map((nombre, i) => ({ nombre, tipo: "cliente", i })), ...proveedores.map((nombre, i) => ({ nombre, tipo: "proveedor", i: i + 5 }))]
    .map(({ nombre, tipo, i }) => ({
      id: id("c", i + 1), empresa_id: EMPRESA_ID, tipo, nif: `B0000000${i + 1}`, nombre, nombre_comercial: null,
      email: `contacto${i + 1}@ejemplo.test`, telefono: null, persona_contacto: null, direccion: null, cp: null, ciudad: "Málaga",
      provincia: "Málaga", pais: "ES", condiciones_pago_dias: 30, forma_pago: "transferencia", iban: null, recargo_equivalencia: false,
      notas: null, activo: true, created_at: creado,
    }));

  const epigrafe: Fila = { id: id("e", 1), empresa_id: EMPRESA_ID, codigo: "844", descripcion: "Servicios de publicidad y diseño", tipo: "profesional", principal: true, created_at: creado };

  const documentos: Fila[] = [];
  const lineas: Fila[] = [];
  const pagos: Fila[] = [];
  let numero = 0;
  const nuevoDoc = (tipo: string, mes: number, dia: number, cliente: number, base: number, opciones: { emitido?: boolean; pagado?: number; estado?: string } = {}) => {
    const emitido = opciones.emitido ?? true;
    const n = documentos.length + 1;
    const docId = id("d", n);
    const cuota = r2(base * 0.21);
    const ret = tipo === "factura" ? r2(base * 0.15) : 0;
    const total = r2(base + cuota - ret);
    const t = terceros[cliente] ?? terceros[0]!;
    const f = fecha(anio, mes, dia);
    const venc = fecha(mes === 12 ? anio + 1 : anio, mes === 12 ? 1 : mes + 1, Math.min(dia, 28));
    if (emitido && tipo === "factura") numero += 1;
    const pagado = opciones.pagado ?? 0;
    const estado = opciones.estado ?? (!emitido ? "borrador" : tipo !== "factura" ? "enviada" : pagado >= total ? "pagada" : pagado > 0 ? "parcial" : venc < hoy.toISOString().slice(0, 10) ? "vencida" : "enviada");
    documentos.push({
      id: docId, empresa_id: EMPRESA_ID, tipo, estado, serie: emitido && tipo === "factura" ? "F" : null, anio: emitido ? anio : null,
      numero: emitido && tipo === "factura" ? numero : null,
      numero_completo: emitido ? (tipo === "factura" ? `F${anio}-${String(numero).padStart(4, "0")}` : `${tipo === "presupuesto" ? "P" : "A"}${anio}-${String(n).padStart(4, "0")}`) : null,
      fecha_emision: emitido ? f : null, fecha_vencimiento: venc, tercero_id: t.id, proyecto_id: null, documento_origen_id: null, rectifica_a_id: null,
      motivo_rectificacion: null, emisor_nif: "00000000T", emisor_nombre: "Laura Demo Martín", receptor_nif: t.nif, receptor_nombre: t.nombre,
      receptor_direccion: null, base_imponible: base, cuota_iva: cuota, recargo_eq: 0, retencion_irpf: ret, total, moneda: "EUR",
      forma_pago: "transferencia", iban_cobro: null, notas: null, emitido_at: emitido ? `${f}T10:00:00Z` : null, enviado_at: null,
      cadena_seq: null, hash_anterior: null, hash_actual: null, huella_registro: null, fecha_hora_registro: null, qr_payload: null,
      created_at: `${f}T09:00:00Z`, updated_at: `${f}T09:00:00Z`,
    });
    lineas.push({
      id: id("l", n), empresa_id: EMPRESA_ID, documento_id: docId, orden: 1, producto_id: null, epigrafe_id: epigrafe.id,
      descripcion: tipo === "factura" ? "Diseño y maquetación" : "Propuesta de servicios", cantidad: 1, precio_unitario: base, descuento_pct: 0,
      base, iva_pct: 21, cuota_iva: cuota, recargo_eq_pct: null, cuota_recargo: 0, irpf_pct: ret ? 15 : 0, retencion: ret,
      tipo_operacion: "general", exento: false, total: r2(base + cuota),
    });
    if (pagado > 0) pagos.push({ id: id("p", pagos.length + 1), empresa_id: EMPRESA_ID, documento_id: docId, fecha: venc < hoy.toISOString().slice(0, 10) ? venc : f, importe: r2(pagado), metodo: "transferencia", created_at: `${f}T12:00:00Z` });
  };

  const importes = [850, 1200, 640, 1500, 980, 720, 2100, 560, 1340, 890, 1750, 600];
  for (let m = 1; m <= mesActual; m++) {
    const base = importes[(m - 1) % importes.length] ?? 800;
    const total = r2(base * 1.06);
    const reciente = m >= mesActual - 1;
    nuevoDoc("factura", m, 5, m % 5, base, { pagado: reciente ? (m === mesActual ? 0 : r2(total / 2)) : total });
    if (m % 3 === 0) nuevoDoc("factura", m, 20, (m + 2) % 5, r2(base / 2), { pagado: m >= mesActual - 2 ? 0 : r2((base / 2) * 1.06) });
  }
  nuevoDoc("presupuesto", mesActual, Math.min(hoy.getDate(), 27), 2, 2400);
  nuevoDoc("albaran", mesActual, Math.min(hoy.getDate(), 27), 1, 300);
  nuevoDoc("factura", mesActual, Math.min(hoy.getDate(), 27), 3, 450, { emitido: false });

  const conceptos: [string, number, string, number][] = [
    ["Material de oficina", 0, "material", 45.5], ["Hosting y dominio", 1, "software", 120], ["Licencia de software de diseño", 1, "software", 60],
    ["Gestoría trimestral", 0, "servicios_profesionales", 90], ["Teléfono e internet", 1, "suministros", 55],
  ];
  const gastos: Fila[] = [];
  const gastosIva: Fila[] = [];
  for (let m = 1; m <= mesActual; m++) {
    conceptos.slice(0, m % 2 === 0 ? 3 : 2).forEach(([concepto, prov, categoria, base], k) => {
      const n = gastos.length + 1;
      const cuota = r2(base * 0.21);
      const p = terceros[5 + prov]!;
      gastos.push({
        id: id("g", n), empresa_id: EMPRESA_ID, fecha: fecha(anio, m, 8 + k * 6), proveedor_nombre: p.nombre, proveedor_nif: p.nif,
        numero_factura: `G-${m}-${k + 1}`, concepto, base_imponible: base, cuota_iva: cuota, recargo_eq: 0, retencion_irpf: 0, total: r2(base + cuota),
        categoria, deducible_pct: 100, archivo_path: null, validado: true, tipo_documento: "factura_completa", metodo_pago: "tarjeta",
        iva_deducible: true, afecto_actividad: true, tipo_retencion: "ninguna", es_bien_inversion: false, created_at: `${fecha(anio, m, 8)}T09:00:00Z`,
      });
      gastosIva.push({ id: id("i", n), empresa_id: EMPRESA_ID, gasto_id: id("g", n), iva_pct: 21, base, cuota });
    });
  }

  const cuotas: Fila[] = Array.from({ length: mesActual }, (_, i) => ({
    id: id("q", i + 1), empresa_id: EMPRESA_ID, periodo: fecha(anio, i + 1, 1), importe: 294, pagada: i + 1 < mesActual, created_at: creado,
  }));
  const productos: Fila[] = (
    [["Diseño de logotipo", 450], ["Maquetación por página", 35], ["Hora de consultoría", 50]] as const
  ).map(([nombre, precio], i) => ({ id: id("s", i + 1), empresa_id: EMPRESA_ID, nombre, descripcion: null, precio, iva_pct: 21, irpf_pct: 15, unidad: "ud", activo: true, created_at: creado }));
  const proyectos: Fila[] = [
    { id: id("r", 1), empresa_id: EMPRESA_ID, tercero_id: terceros[0]!.id, nombre: "Rediseño de marca", estado: "activo", tarifa_hora: 50, presupuesto: 2400, created_at: creado },
    { id: id("r", 2), empresa_id: EMPRESA_ID, tercero_id: terceros[2]!.id, nombre: "Web corporativa", estado: "activo", tarifa_hora: 45, presupuesto: 3200, created_at: creado },
  ];
  const tareas: Fila[] = [
    { id: id("t", 1), empresa_id: EMPRESA_ID, proyecto_id: id("r", 1), tercero_id: terceros[0]!.id, titulo: "Bocetos iniciales", estado: "hecha", prioridad: "media", vence: null, created_at: creado },
    { id: id("t", 2), empresa_id: EMPRESA_ID, proyecto_id: id("r", 2), tercero_id: terceros[2]!.id, titulo: "Maquetar portada", estado: "pendiente", prioridad: "alta", vence: fecha(anio, mesActual, 28), created_at: creado },
  ];
  const registros: Fila[] = [
    { id: id("h", 1), empresa_id: EMPRESA_ID, proyecto_id: id("r", 2), tercero_id: terceros[2]!.id, fecha: fecha(anio, mesActual, 1), horas: 3.5, descripcion: "Estructura de la web", facturable: true, facturado: false, documento_id: null, created_at: creado },
  ];

  return {
    empresas: [empresa], perfil_fiscal: [perfil], terceros, epigrafes_iae: [epigrafe], documentos, documento_lineas: lineas, pagos,
    gastos, gastos_iva: gastosIva, cuotas_autonomo: cuotas, productos_servicios: productos, proyectos, tareas, registros_tiempo: registros,
    miembros: [{ id: id("m", 1), empresa_id: EMPRESA_ID, user_id: USUARIO_ID, rol: "owner", created_at: creado }],
    bienes_inversion: [], movimientos_banco: [], reglas_conciliacion: [], series_numeracion: [], enlaces_firma: [], audit_log: [],
    vf_registros: [], vf_registro_eventos: [], vf_envios: [],
  };
}
