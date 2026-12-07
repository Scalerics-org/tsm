import { useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import type { Enganche } from "@shared/taller/equipos";

/**
 * Los equipos del Taller (migración 0067): qué tractor lleva a qué remolque. Almacén del navegador, igual que el de las cubiertas:
 * trae los enganches y el contador de km de equipo de cada remolque, y manda cada cambio como una INTENCIÓN al servidor.
 */

export interface EstadoDeEquipos {
  listo: boolean;
  enganches: Enganche[];
  /** El contador de km de equipo de hoy de cada remolque (id → km). */
  km_equipo_hoy: Record<number, number>;
}

let estado: EstadoDeEquipos = { listo: false, enganches: [], km_equipo_hoy: {} };
const oyentes = new Set<() => void>();

export const suscribirEquipos = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
export const instantaneaDeEquipos = () => estado;

export const useEquipos = (): EstadoDeEquipos => useSyncExternalStore(suscribirEquipos, instantaneaDeEquipos, instantaneaDeEquipos);

/** Trae los enganches. Si falla no rompe nada: sin equipos el Taller se ve como antes (los remolques en 0 km). */
export async function recargarEquipos(): Promise<void> {
  try {
    const r = await api.get<{ enganches: Enganche[]; km_equipo_hoy: Record<number, number> }>("/taller/equipos");
    estado = { listo: true, enganches: r.enganches, km_equipo_hoy: r.km_equipo_hoy };
  } catch {
    estado = { ...estado, listo: true };
  }
  oyentes.forEach((f) => f());
}

/** El enganche abierto de un remolque (el tractor que lo lleva hoy). */
export const engancheDelRemolque = (e: EstadoDeEquipos, remolqueId: number): Enganche | undefined => e.enganches.find((x) => x.remolque_id === remolqueId && x.hasta == null);
/** El enganche abierto de un tractor (el remolque que lleva hoy). */
export const engancheDelTractor = (e: EstadoDeEquipos, tractorId: number): Enganche | undefined => e.enganches.find((x) => x.tractor_id === tractorId && x.hasta == null);

export interface OdometroConocido {
  km: number;
  fecha: string;
  fuente: "surtida" | "lectura" | "hoy";
}

/** El tacógrafo conocido de un camión en una fecha (para precargar el diálogo). `null` si no se sabe nada. */
export const odometroConocido = (truckId: number, fecha: string) => api.get<OdometroConocido | null>(`/taller/equipos/odometro/${truckId}?fecha=${encodeURIComponent(fecha)}`);

export interface PedidoDeEquipo {
  remolque_id: number;
  /** Con `desenganchar` no se manda. */
  tractor_id?: number;
  fecha: string;
  km_tractor_viejo?: number;
  km_tractor_nuevo?: number;
  visto: { abierto_del_remolque: number | null; abierto_del_tractor: number | null };
}

async function escribirEquipo(ruta: string, p: PedidoDeEquipo): Promise<string[]> {
  try {
    const r = await api.post<{ avisos?: string[] }>(ruta, p);
    return r?.avisos ?? [];
  } finally {
    await recargarEquipos();
  }
}

export const engancharRemolque = (p: PedidoDeEquipo) => escribirEquipo("/taller/equipos/enganchar", p);
export const desengancharRemolque = (p: PedidoDeEquipo) => escribirEquipo("/taller/equipos/desenganchar", p);
