/**
 * Datos de EJEMPLO del modo demo (en memoria, nunca se guardan en Supabase). Nombres y NIF inventados.
 * Se generan respecto al año en curso para que panel, fiscal y cobros tengan contenido.
 */
import { piscinasDemo } from "./piscinas";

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

  const ahoraIso = hoy.toISOString();
  const haceMin = (m: number) => new Date(hoy.getTime() - m * 60_000).toISOString();
  const enSeg = (s: number) => new Date(hoy.getTime() + s * 1000).toISOString();

  const plantillaUno: Fila = {
    id: id("cp", 1),
    empresa_id: EMPRESA_ID,
    nombre: "Presentación OCT y seguro decenal",
    asunto: "Colaboración en obra nueva · {{Empresa}}",
    cuerpo: "Estimado {{Nombre}}:\n\nLe escribo porque en {{Empresa}} trabajan proyectos de edificación y en obra nueva el seguro decenal y el control técnico (OCT) suelen generar retrasos si se dejan para el final.\n\nSi le parece útil, podemos revisar juntos cómo encajarlo en su próxima promoción en una llamada breve.\n\nUn saludo,\nLaura Demo\n\nSi no desea recibir más correos, responda indicando BAJA.",
    created_at: creado,
    updated_at: haceMin(1440),
  };
  const plantillaDos: Fila = {
    id: id("cp", 2),
    empresa_id: EMPRESA_ID,
    nombre: "Contacto inicial estudios de arquitectura",
    asunto: "Soporte técnico para {{Empresa}}",
    cuerpo: "Estimado {{Nombre}}:\n\nColaboramos con estudios como {{Empresa}} para coordinar la documentación técnica de inicio de obra con promotores y autopromotores.\n\nCuando tenga un hueco esta semana podemos comentar si encaja con sus proyectos en curso.\n\nUn saludo,\nLaura Demo\n\nSi prefiere no recibir más mensajes, responda a este correo indicando BAJA.",
    created_at: creado,
    updated_at: haceMin(2880),
  };
  const campanaPlantillas: Fila[] = [plantillaUno, plantillaDos];

  const contactosBase: readonly [string, string, string, string, string, "no" | "pendiente" | "hecha"][] = [
    ["obra@ejemplo-uno.es", "Carlos Ruiz", "Construcciones Ejemplo SL", "600111222", "", "hecha"],
    ["info@demo-dos.es", "", "Promociones Demo SA", "951000222", "600222333", "no"],
    ["laura@prueba-tres.es", "Laura Gómez", "Arquitectura Prueba SLP", "600333444", "", "hecha"],
    ["contacto@muestra-cuatro.es", "Javier Morales", "Reformas Muestra SL", "600444555", "", "pendiente"],
    ["hola@ficticio-cinco.es", "Marta Díaz", "Estudio Ficticio", "600555666", "", "no"],
    ["proyectos@modelo-seis.es", "Andrés Vega", "Edificaciones Modelo SL", "600666777", "", "pendiente"],
    ["tecnico@ensayo-siete.es", "Elena Navarro", "Ingeniería Ensayo SA", "600777888", "", "no"],
    ["baja@ejemplo-ocho.es", "Pedro Soto", "Obras Ejemplo Ocho SL", "600888999", "", "no"],
  ];
  const campanaContactos: Fila[] = contactosBase.map(([email, nombre, empresa_nombre, telefono, telefono2, limpieza], i) => ({
    id: id("cc", i + 1),
    empresa_id: EMPRESA_ID,
    email,
    nombre,
    empresa_nombre,
    telefono,
    telefono2,
    origen: "ejemplo-promotoras.xlsx",
    limpieza,
    bruto: limpieza === "hecha" ? { nombre: nombre.toUpperCase(), empresa: empresa_nombre.toUpperCase() } : null,
    created_by: USUARIO_ID,
    created_at: haceMin(600 - i * 10),
  }));

  const campanaBajas: Fila[] = [
    { empresa_id: EMPRESA_ID, email: "baja@ejemplo-ocho.es", motivo: "Respondió BAJA al correo inicial", origen: "respuesta", created_by: null, created_at: haceMin(180) },
    { empresa_id: EMPRESA_ID, email: "noescribir@ejemplo-nueve.es", motivo: "Baja solicitada por teléfono", origen: "manual", created_by: USUARIO_ID, created_at: haceMin(1200) },
  ];

  const camp1Id = id("cm", 1);
  const camp2Id = id("cm", 2);
  const campanas: Fila[] = [
    {
      id: camp1Id,
      empresa_id: EMPRESA_ID,
      nombre: "Seguro decenal · campaña demo",
      plantilla_id: plantillaUno.id,
      asunto: plantillaUno.asunto,
      cuerpo: plantillaUno.cuerpo,
      modo: "simulacion",
      estado: "en_marcha",
      motivo_pausa: null,
      horario_laboral: true,
      tope_hora: 200,
      permite_reenvio: false,
      gate_aprobado_at: haceMin(90),
      gate_aprobado_por: USUARIO_ID,
      iniciada_at: haceMin(120),
      terminada_at: null,
      created_by: USUARIO_ID,
      created_at: haceMin(150),
    },
    {
      id: camp2Id,
      empresa_id: EMPRESA_ID,
      nombre: "Estudios de arquitectura · revisión 10/10",
      plantilla_id: plantillaDos.id,
      asunto: plantillaDos.asunto,
      cuerpo: plantillaDos.cuerpo,
      modo: "simulacion",
      estado: "revision",
      motivo_pausa: null,
      horario_laboral: true,
      tope_hora: 120,
      permite_reenvio: false,
      gate_aprobado_at: null,
      gate_aprobado_por: null,
      iniciada_at: haceMin(300),
      terminada_at: null,
      created_by: USUARIO_ID,
      created_at: haceMin(360),
    },
  ];

  const enviosBase: readonly [string, number, string, string, string, string | null, number | null, string | null][] = [
    [camp1Id, 0, "obra@ejemplo-uno.es", "Carlos Ruiz", "Construcciones Ejemplo SL", "simulado", 45, null],
    [camp1Id, 1, "info@demo-dos.es", "", "Promociones Demo SA", "simulado", 44, null],
    [camp1Id, 2, "laura@prueba-tres.es", "Laura Gómez", "Arquitectura Prueba SLP", "incierto", 30, "El trabajador se cortó durante el envío: comprueba en el buzón si salió"],
    [camp1Id, 3, "contacto@muestra-cuatro.es", "Javier Morales", "Reformas Muestra SL", "enviando", 1, null],
    [camp1Id, 4, "hola@ficticio-cinco.es", "Marta Díaz", "Estudio Ficticio", "pendiente", null, null],
    [camp1Id, 5, "proyectos@modelo-seis.es", "Andrés Vega", "Edificaciones Modelo SL", "pendiente", null, null],
    [camp1Id, 6, "tecnico@ensayo-siete.es", "Elena Navarro", "Ingeniería Ensayo SA", "pendiente", null, null],
    [camp2Id, 0, "obra@ejemplo-uno.es", "Carlos Ruiz", "Construcciones Ejemplo SL", "simulado", 260, null],
    [camp2Id, 1, "laura@prueba-tres.es", "Laura Gómez", "Arquitectura Prueba SLP", "simulado", 259, null],
    [camp2Id, 2, "hola@ficticio-cinco.es", "Marta Díaz", "Estudio Ficticio", "pendiente", null, null],
  ];
  const campanaEnvios: Fila[] = enviosBase.map(([campana_id, orden, email, nombre, empresa_nombre, estado, min, error], i) => ({
    id: id("ce", i + 1),
    campana_id,
    empresa_id: EMPRESA_ID,
    contacto_id: id("cc", orden + 1),
    email,
    nombre,
    empresa_nombre,
    asunto: `Colaboración en obra nueva · ${empresa_nombre}`,
    cuerpo: `Estimado ${nombre || `equipo de ${empresa_nombre}`}:\n\nCorreo de ejemplo renderizado para ${empresa_nombre}.\n\nSi no desea recibir más correos, responda indicando BAJA.`,
    orden,
    estado,
    intentos: min === null ? 0 : 1,
    codigo: estado === "simulado" ? "250" : null,
    error,
    message_id: estado === "simulado" ? `<demo-${i + 1}@ejemplo-uno.es>` : null,
    tomado_at: min === null ? null : haceMin(min),
    enviado_at: estado === "simulado" && min !== null ? haceMin(min) : null,
    created_at: haceMin(150),
  }));

  const campanaRespuestas: Fila[] = [
    {
      id: id("cr", 1),
      empresa_id: EMPRESA_ID,
      message_id: "<resp-demo-1@ejemplo-uno.es>",
      de_email: "obra@ejemplo-uno.es",
      de_nombre: "Carlos Ruiz · Construcciones Ejemplo SL",
      asunto: "Re: Colaboración en obra nueva · Construcciones Ejemplo SL",
      texto: "Buenos días:\n\nNos interesa conocer cómo coordináis la OCT para una promoción pequeña de viviendas. ¿Podéis llamarnos el lunes por la mañana?\n\nUn saludo,\nCarlos",
      fecha: haceMin(95),
      in_reply_to: "<demo-1@ejemplo-uno.es>",
      referencias: ["<demo-1@ejemplo-uno.es>"],
      clasificacion: "interesado",
      estado: "por_contestar",
      propuesta: "Buenos días, Carlos:\n\nGracias por responder. El lunes por la mañana te llamo para ver la promoción y explicarte los pasos de la OCT y el seguro decenal.\n\nUn saludo,\nLaura",
      propuesta_estado: "lista",
      propuesta_error: null,
      aprobada_texto: null,
      envio_programado_at: null,
      envio_tomado_at: null,
      enviada_at: null,
      envio_error: null,
      created_at: haceMin(94),
      updated_at: haceMin(90),
    },
    {
      id: id("cr", 2),
      empresa_id: EMPRESA_ID,
      message_id: "<resp-demo-2@demo-dos.es>",
      de_email: "info@demo-dos.es",
      de_nombre: "Promociones Demo SA",
      asunto: "Re: Colaboración en obra nueva · Promociones Demo SA",
      texto: "Hola, ¿qué documentación necesitáis para empezar a revisar un proyecto de 12 viviendas?",
      fecha: haceMin(140),
      in_reply_to: "<demo-2@ejemplo-uno.es>",
      referencias: ["<demo-2@ejemplo-uno.es>"],
      clasificacion: "informacion",
      estado: "por_contestar",
      propuesta: null,
      propuesta_estado: null,
      propuesta_error: null,
      aprobada_texto: null,
      envio_programado_at: null,
      envio_tomado_at: null,
      enviada_at: null,
      envio_error: null,
      created_at: haceMin(139),
      updated_at: haceMin(139),
    },
    {
      id: id("cr", 3),
      empresa_id: EMPRESA_ID,
      message_id: "<resp-demo-3@ejemplo-ocho.es>",
      de_email: "baja@ejemplo-ocho.es",
      de_nombre: "Pedro Soto",
      asunto: "Re: Colaboración en obra nueva",
      texto: "BAJA",
      fecha: haceMin(185),
      in_reply_to: null,
      referencias: [],
      clasificacion: "baja",
      estado: "descartada",
      propuesta: null,
      propuesta_estado: null,
      propuesta_error: null,
      aprobada_texto: null,
      envio_programado_at: null,
      envio_tomado_at: null,
      enviada_at: null,
      envio_error: null,
      created_at: haceMin(180),
      updated_at: haceMin(180),
    },
    {
      id: id("cr", 4),
      empresa_id: EMPRESA_ID,
      message_id: "<resp-demo-4@ficticio-cinco.es>",
      de_email: "hola@ficticio-cinco.es",
      de_nombre: "Estudio Ficticio",
      asunto: "Respuesta automática: fuera de oficina",
      texto: "Estaremos fuera de la oficina hasta el próximo lunes. Responderemos a nuestra vuelta.",
      fecha: haceMin(240),
      in_reply_to: null,
      referencias: [],
      clasificacion: "automatico",
      estado: "leida",
      propuesta: null,
      propuesta_estado: null,
      propuesta_error: null,
      aprobada_texto: null,
      envio_programado_at: null,
      envio_tomado_at: null,
      enviada_at: null,
      envio_error: null,
      created_at: haceMin(239),
      updated_at: haceMin(239),
    },
  ];

  const campanaAprendizaje: Fila[] = [
    {
      id: id("ca", 1),
      empresa_id: EMPRESA_ID,
      cliente: "¿Qué documentación hace falta para estudiar una obra nueva?",
      respuesta: "Buenos días:\n\nCon el proyecto básico, el estudio geotécnico y la fecha prevista de inicio podemos revisarlo y orientarte. Si quieres lo comentamos en 5 minutos por teléfono.\n\nUn saludo.",
      huella: "demo-huella-1",
      activo: true,
      created_at: haceMin(2000),
    },
    {
      id: id("ca", 2),
      empresa_id: EMPRESA_ID,
      cliente: "Ahora mismo no tenemos promociones en marcha, quizá en primavera.",
      respuesta: "Perfecto, gracias por avisar. Quedamos a tu disposición si más adelante arrancáis algún proyecto.\n\nUn saludo.",
      huella: "demo-huella-2",
      activo: false,
      created_at: haceMin(4000),
    },
  ];

  const campTrabajador: Fila[] = [
    {
      empresa_id: EMPRESA_ID,
      latido_at: ahoraIso,
      estado: "enviando",
      mensaje: "Modo demostración · esperando siguiente pausa",
      live: false,
      version: "demo-1.0",
      siguiente_envio_at: enSeg(15),
      buzon_leido_at: haceMin(4),
    },
  ];

  return {
    empresas: [empresa], perfil_fiscal: [perfil], terceros, epigrafes_iae: [epigrafe], documentos, documento_lineas: lineas, pagos,
    gastos, gastos_iva: gastosIva, cuotas_autonomo: cuotas, productos_servicios: productos, proyectos, tareas, registros_tiempo: registros,
    miembros: [{ id: id("m", 1), empresa_id: EMPRESA_ID, user_id: USUARIO_ID, rol: "owner", created_at: creado }],
    bienes_inversion: [], movimientos_banco: [], reglas_conciliacion: [], series_numeracion: [], enlaces_firma: [], audit_log: [],
    vf_registros: [], vf_registro_eventos: [], vf_envios: [],
    campanas, campana_envios: campanaEnvios, campana_contactos: campanaContactos, campana_respuestas: campanaRespuestas,
    ...piscinasDemo(EMPRESA_ID, anio),
    campana_plantillas: campanaPlantillas, campana_bajas: campanaBajas, campana_aprendizaje: campanaAprendizaje, camp_trabajador: campTrabajador,
  };
}
