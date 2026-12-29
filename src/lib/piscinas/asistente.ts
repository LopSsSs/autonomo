/** Una pregunta al asistente: contexto de la obra, historial del mismo ámbito y guardado de ambos mensajes. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { preguntarGemini, type Parte, type RespuestaIA, type Turno } from "./gemini";
import { AVISO_CUADROS, contextoObra, SISTEMA } from "./prompts";
import { BUCKET, comprobar, obtenerObra } from "./servicio";
import type { Equipo, Mensaje } from "./tipos";

export const esquemaPregunta = z.object({
  empresaId: z.string().uuid(),
  obraId: z.string().uuid().nullable(),
  ambito: z.enum(["general", "cuadros"]),
  pregunta: z.string().trim().min(1, "Escribe la pregunta").max(4000, "La pregunta es demasiado larga"),
  fotoRuta: z.string().max(200).nullable(),
});
export type Pregunta = z.infer<typeof esquemaPregunta>;

/** La foto debe estar en la carpeta de la propia empresa y solo se admite en el modo de cuadros. */
export function fotoPermitida(p: Pick<Pregunta, "empresaId" | "ambito" | "fotoRuta">): boolean {
  if (p.fotoRuta === null) return true;
  return p.ambito === "cuadros" && new RegExp(`^${p.empresaId}/chat/[0-9a-f-]{36}\\.jpg$`, "i").test(p.fotoRuta);
}

export async function responder(sb: SupabaseClient, p: Pregunta, clave: string, ia = preguntarGemini, modelo?: string): Promise<RespuestaIA> {
  if (!fotoPermitida(p)) return { ok: false, status: 400, error: "Foto no válida" };

  let contexto = "";
  if (p.obraId) {
    const obra = await obtenerObra(sb, p.empresaId, p.obraId);
    if (!obra) return { ok: false, status: 404, error: "La obra no existe" };
    const eq = comprobar(await sb.from("piscina_equipos").select("*").eq("obra_id", obra.id));
    contexto = `\n\n--- DATOS DE LA OBRA ABIERTA ---\n${contextoObra(obra, (eq.data ?? []) as Equipo[])}`;
  }

  let consulta = sb.from("piscina_mensajes").select("*").eq("empresa_id", p.empresaId).eq("ambito", p.ambito);
  consulta = p.obraId ? consulta.eq("obra_id", p.obraId) : consulta.is("obra_id", null);
  const previos = comprobar(await consulta.order("created_at", { ascending: false }).limit(10));
  const turnos: Turno[] = ((previos.data ?? []) as Mensaje[]).reverse().map((m) => ({
    role: m.rol === "usuario" ? "user" : "model", parts: [{ text: m.texto }],
  }));
  while (turnos[0]?.role === "model") turnos.shift();

  const parts: Parte[] = [{ text: p.pregunta }];
  if (p.fotoRuta) {
    const { data, error } = await sb.storage.from(BUCKET).download(p.fotoRuta);
    if (error || !data) return { ok: false, status: 400, error: "No se pudo leer la foto" };
    parts.unshift({ inline_data: { mime_type: "image/jpeg", data: Buffer.from(await data.arrayBuffer()).toString("base64") } });
  }
  turnos.push({ role: "user", parts });

  const r = await ia({ clave, sistema: SISTEMA[p.ambito] + contexto, turnos, modelo });
  if (!r.ok) return r;
  // El aviso de seguridad eléctrica no depende de que el modelo se acuerde.
  const texto = p.ambito === "cuadros" ? `${AVISO_CUADROS}\n\n${r.texto}` : r.texto;

  const base = { empresa_id: p.empresaId, obra_id: p.obraId, ambito: p.ambito };
  const ahora = Date.now();
  comprobar(await sb.from("piscina_mensajes").insert([
    { ...base, rol: "usuario", texto: p.pregunta, foto_ruta: p.fotoRuta, created_at: new Date(ahora).toISOString() },
    { ...base, rol: "asistente", texto, foto_ruta: null, created_at: new Date(ahora + 1).toISOString() },
  ]));
  return { ok: true, texto };
}
