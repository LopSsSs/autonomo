/** Texto de un parte listo para pegar en WhatsApp. */
import { fechaES } from "@/lib/utils";
import { num1 } from "./calculos";
import type { Obra, Parte } from "./tipos";

export function resumenParte(obra: Pick<Obra, "nombre" | "direccion">, p: Parte): string {
  return [
    `*Parte de obra · ${obra.nombre}*`,
    obra.direccion,
    `Fecha: ${fechaES(p.fecha)}${p.horas !== null ? ` · ${num1(Number(p.horas))} h` : ""}`,
    "",
    `*Trabajo realizado:*\n${p.trabajo}`,
    p.materiales ? `\n*Materiales:*\n${p.materiales}` : null,
    p.incidencias ? `\n*Incidencias:*\n${p.incidencias}` : null,
  ].filter((l) => l !== null && l !== undefined).join("\n").trim();
}
