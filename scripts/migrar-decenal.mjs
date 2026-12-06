#!/usr/bin/env node
/**
 * Fase 3 · Migración de «Decenal Envíos» (carpeta data/ de la app antigua) a las tablas de Campañas de Autónomo.
 *
 * NO toca ninguna base de datos: genera un archivo SQL idempotente (se puede aplicar dos veces sin duplicar nada)
 * que se aplica a mano, con el OK de David. El SQL lleva correos reales: guárdalo FUERA del repositorio.
 *
 *   node scripts/migrar-decenal.mjs --data C:/dev/Decenaldirecto/app-envios/data --empresa <uuid> --salida C:/ruta/fuera/migracion.sql
 *
 * Qué migra:
 *  - bajas-rgpd.json          → campana_bajas (origen «migracion»): esas personas no vuelven a recibir nada.
 *  - historico-enviados.json  → una campaña «Histórico Decenal Envíos» (modo real, terminada) con sus envíos «enviado»:
 *                               así Autónomo sabe a quién ya se escribió y no repite.
 *  - plantillas.json          → campana_plantillas.
 *  - respuestas.json          → campana_respuestas (estado y clasificación traducidos).
 *  - aprendizaje.json         → campana_aprendizaje (los que hablan de dinero o estaban descartados quedan inactivos).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

function argumento(nombre) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const COMPACTO = process.argv.includes("--compacto");
const DIR = argumento("data");
const EMPRESA = argumento("empresa");
const SALIDA = argumento("salida");
if (!DIR || !EMPRESA || !SALIDA) {
  console.error("Uso: node scripts/migrar-decenal.mjs --data <carpeta data> --empresa <uuid empresa> --salida <archivo.sql>");
  process.exit(1);
}
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(EMPRESA)) {
  console.error("--empresa debe ser un UUID.");
  process.exit(1);
}
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
if (path.resolve(SALIDA).toLowerCase().startsWith(REPO.toLowerCase() + path.sep)) {
  console.error("El SQL lleva correos reales: elige una --salida FUERA del repositorio.");
  process.exit(1);
}

const leer = (nombre) => {
  const p = path.join(DIR, nombre);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : [];
};
const lit = (v, max) => {
  if (v === null || v === undefined || v === "") return "null";
  const s = String(v).replace(/\u0000/g, "");
  return `'${(max ? s.slice(0, max) : s).replace(/'/g, "''")}'`;
};
const txt = (v, max) => (lit(v, max) === "null" ? "''" : lit(v, max));
const fecha = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "now()" : `'${d.toISOString()}'::timestamptz`;
};
const email = (v) => String(v ?? "").trim().toLowerCase();
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e) && e.length <= 254;
const arr = (a) => {
  const items = (Array.isArray(a) ? a : []).slice(-20).map((x) => lit(x, 300)).filter((x) => x !== "null");
  return items.length ? `array[${items.join(",")}]::text[]` : "'{}'::text[]";
};

const bajas = leer("bajas-rgpd.json");
const historico = leer("historico-enviados.json");
const plantillas = leer("plantillas.json");
const respuestas = leer("respuestas.json");
const aprendizaje = leer("aprendizaje.json");

const E = `'${EMPRESA}'::uuid`;
const CAMP = `md5(${E}::text || ':decenal-historico')::uuid`;
const sql = [];
const cuenta = { bajas: 0, plantillas: 0, envios: 0, respuestas: 0, aprendizaje: 0, descartados: 0 };

sql.push("-- Migración «Decenal Envíos» → Autónomo · Campañas. Idempotente. Contiene datos personales: no subir a git.");
sql.push("begin;");
sql.push(`do $chk$ begin if not exists (select 1 from public.empresas where id = ${E}) then raise exception 'La empresa no existe'; end if; end $chk$;`);

for (const b of bajas) {
  const e = email(b.email);
  if (!emailOk(e)) { cuenta.descartados++; continue; }
  sql.push(`insert into public.campana_bajas (empresa_id, email, motivo, origen, created_by, created_at) values (${E}, ${lit(e)}, ${txt(b.motivo, 300)}, 'migracion', null, ${fecha(b.fecha)}) on conflict do nothing;`);
  cuenta.bajas++;
}

const plantillaPorId = new Map(plantillas.map((p) => [p.id, p]));
for (const p of plantillas) {
  if (!p.asunto || !p.cuerpo) { cuenta.descartados++; continue; }
  const id = `md5(${E}::text || ':decenal-plantilla:' || ${lit(p.id)})::uuid`;
  sql.push(`insert into public.campana_plantillas (id, empresa_id, nombre, asunto, cuerpo, updated_at) values (${id}, ${E}, ${lit(p.nombre || "Plantilla", 120)}, ${lit(p.asunto, 200)}, ${lit(p.cuerpo, 8000)}, ${fecha(p.actualizada)}) on conflict (id) do nothing;`);
  cuenta.plantillas++;
}

if (historico.length) {
  const fechas = historico.map((h) => new Date(h.fecha).getTime()).filter(Number.isFinite);
  const primera = plantillas[0];
  sql.push(`insert into public.campanas (id, empresa_id, nombre, asunto, cuerpo, modo, estado, horario_laboral, iniciada_at, terminada_at, created_by)
values (${CAMP}, ${E}, 'Histórico Decenal Envíos (importado)', ${lit(primera?.asunto || "Envío anterior", 200)}, ${lit(primera?.cuerpo || "Envío anterior importado de Decenal Envíos.", 8000)}, 'real', 'terminada', true,
        ${fechas.length ? fecha(Math.min(...fechas)) : "now()"}, ${fechas.length ? fecha(Math.max(...fechas)) : "now()"}, null) on conflict (id) do nothing;`);
  const filasCompactas = [];
  historico.forEach((h, i) => {
    const e = email(h.email);
    if (!emailOk(e)) { cuenta.descartados++; return; }
    const p = plantillaPorId.get(h.plantillaId);
    if (COMPACTO) {
      // Sin repetir el cuerpo (la base lo toma de la plantilla) y sin Message-ID: las respuestas se casan por el correo del remitente.
      filasCompactas.push(`(${lit(e)}, ${lit(p ? h.plantillaId : "-")}, ${i}, ${fecha(h.fecha)})`);
    } else {
      sql.push(`insert into public.campana_envios (campana_id, empresa_id, email, asunto, cuerpo, orden, estado, codigo, message_id, tomado_at, enviado_at) values (${CAMP}, ${E}, ${lit(e)}, ${lit(p?.asunto || "Envío anterior", 200)}, ${lit(p?.cuerpo || "Envío anterior importado de Decenal Envíos.", 8000)}, ${i}, 'enviado', '250', ${lit(h.messageId, 300)}, ${fecha(h.fecha)}, ${fecha(h.fecha)}) on conflict (campana_id, email) do nothing;`);
    }
    cuenta.envios++;
  });
  for (let i = 0; i < filasCompactas.length; i += 150) {
    sql.push(`insert into public.campana_envios (campana_id, empresa_id, email, asunto, cuerpo, orden, estado, codigo, message_id, tomado_at, enviado_at)
select ${CAMP}, ${E}, v.email, coalesce(p.asunto, 'Envío anterior'), coalesce(p.cuerpo, 'Envío anterior importado de Decenal Envíos.'), v.orden, 'enviado', '250', null, v.f, v.f
from (values
${filasCompactas.slice(i, i + 150).join(",\n")}
) as v(email, pid, orden, f)
left join public.campana_plantillas p on p.id = md5(${E}::text || ':decenal-plantilla:' || v.pid)::uuid
on conflict (campana_id, email) do nothing;`);
  }
}

const ESTADO = { enviada: "contestada", respondida_fuera: "contestada", descartada: "descartada", sin_respuesta: "descartada" };
const CLASE = { caliente: "interesado", tibio_futuro: "informacion" };
for (const r of respuestas) {
  if (!r.messageId) { cuenta.descartados++; continue; }
  const clasificacion = r.tipo === "baja" || r.posibleBaja ? "baja" : r.tipo === "automatica" || r.tipo === "rebote" ? "automatico" : CLASE[r.clasificacion] ?? "otro";
  const estado = ESTADO[r.estado] ?? "por_contestar";
  const ultima = Array.isArray(r.propuestas) && r.propuestas.length ? r.propuestas[r.propuestas.length - 1] : null;
  const enviada = r.estado === "enviada" && r.final?.fecha ? fecha(r.final.fecha) : "null";
  sql.push(`insert into public.campana_respuestas (empresa_id, message_id, de_email, de_nombre, asunto, texto, fecha, referencias, clasificacion, estado, propuesta, propuesta_estado, aprobada_texto, enviada_at)
values (${E}, ${lit(r.messageId, 300)}, ${txt(email(r.email), 254)}, ${txt(r.nombre, 200)}, ${txt(r.asunto, 300)}, ${txt(r.propio || r.texto, 20000)}, ${fecha(r.fecha)}, ${arr(r.references)}, '${clasificacion}', '${estado}', ${ultima ? lit(ultima.cuerpo, 6000) : "null"}, ${ultima?.cuerpo ? "'lista'" : "null"}, ${r.estado === "enviada" && r.final?.cuerpo ? lit(r.final.cuerpo, 6000) : "null"}, ${enviada}) on conflict (empresa_id, message_id) do nothing;`);
  cuenta.respuestas++;
}

for (const a of aprendizaje) {
  if (!a.cliente || !a.respuesta) { cuenta.descartados++; continue; }
  const c = lit(a.cliente, 4000), rr = lit(a.respuesta, 4000);
  sql.push(`insert into public.campana_aprendizaje (empresa_id, cliente, respuesta, huella, activo, created_at) values (${E}, ${c}, ${rr}, encode(extensions.digest(${c} || '|' || ${rr}, 'sha256'), 'hex'), ${a.conDinero || a.descartado ? "false" : "true"}, ${fecha(a.fecha)}) on conflict (empresa_id, huella) do nothing;`);
  cuenta.aprendizaje++;
}

sql.push("commit;");
writeFileSync(SALIDA, sql.join("\n") + "\n", "utf8");
console.log(`SQL generado en ${SALIDA} (sin aplicar):`);
console.log(`  bajas ${cuenta.bajas} · plantillas ${cuenta.plantillas} · envíos históricos ${cuenta.envios} · respuestas ${cuenta.respuestas} · ejemplos ${cuenta.aprendizaje} · descartados ${cuenta.descartados}`);
