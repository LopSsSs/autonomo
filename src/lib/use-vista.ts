"use client";
import * as React from "react";
import { useEmpresa } from "@/components/providers/empresa-provider";
import { claveVista, estaCaducada, fijarAmbito, leerEstado, revalidar, suscribir, type EstadoEntrada } from "./cache-vistas";

const EN_NAVEGADOR = typeof window !== "undefined";
/** Un dato de menos de 30 s no se vuelve a pedir al volver a la vista; uno más viejo se pinta y se revalida detrás. */
const FRESCO_MS = 30_000;
const SIN_DATOS: EstadoEntrada<never> = Object.freeze({ actualizado: 0, cargando: false });

/**
 * Datos de una vista con caché «stale-while-revalidate» aislada por usuario + empresa + vista + filtros.
 * Devuelve el último dato conocido al instante (o `undefined` la primera vez) y revalida en segundo plano.
 * `cargar` debe lanzar un Error si la consulta falla (el mensaje se muestra en `error`).
 */
export function useVista<T>(vista: string, filtros: unknown, cargar: () => Promise<T>, activo = true) {
  const { userId, empresa } = useEmpresa();
  // Solo en el navegador: en el servidor el módulo es compartido entre peticiones de distintos usuarios.
  if (EN_NAVEGADOR) fijarAmbito(userId, empresa.id);
  const clave = claveVista({ userId, empresaId: empresa.id }, vista, filtros);

  // La función de carga más reciente, sin que su identidad dispare nuevas peticiones.
  const cargarRef = React.useRef(cargar);
  cargarRef.current = cargar;

  const estado = React.useSyncExternalStore(
    React.useCallback((f: () => void) => suscribir(clave, f), [clave]),
    () => leerEstado<T>(clave),
    () => SIN_DATOS as EstadoEntrada<T>,
  );

  // Revalida al montar, al cambiar la clave y cuando una mutación marca la vista como caducada.
  React.useEffect(() => {
    if (!activo || estado.cargando) return;
    const viejo = Date.now() - estado.actualizado > FRESCO_MS;
    if (estaCaducada(clave) || viejo) void revalidar(clave, () => cargarRef.current(), viejo);
  }, [clave, estado, activo]);

  const recargar = React.useCallback(() => revalidar(clave, () => cargarRef.current(), true), [clave]);
  return { datos: estado.datos, error: estado.error ?? null, cargando: estado.cargando, recargar };
}

/** Valor que solo cambia tras `ms` sin cambios (para buscadores). */
export function useDebounce<T>(valor: T, ms = 250): T {
  const [v, setV] = React.useState(valor);
  React.useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}
