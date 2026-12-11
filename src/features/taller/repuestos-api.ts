import { useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import type { CondicionDeRepuesto } from "@shared/taller/repuestos";

/**
 * Los repuestos del Taller (migración 0071), de la base. Almacén del navegador como el de las baterías: trae todo de una vez
 * (`GET /api/taller/repuestos`: pocos renglones) y manda cada cambio como una intención al servidor; después vuelve a traer.
 */

export interface RepuestoDeLaBase {
  id: number;
  nombre: string;
  condicion: CondicionDeRepuesto;
  obs: string;
  existencia: number;
}

export interface MovimientoDeRepuesto {
  id: number;
  repuesto_id: number;
  fecha: string;
  /** Con signo: positivo entró, negativo salió. */
  cantidad: number;
  truck_id: number | null;
  matricula: string | null;
  obs: string;
}

export interface DatosDeRepuestos {
  repuestos: RepuestoDeLaBase[];
  movimientos: MovimientoDeRepuesto[];
  vehiculos: { id: number; plate: string }[];
}

export interface EstadoDeRepuestos extends DatosDeRepuestos {
  listo: boolean;
  /** Se pudo leer del servidor (false si falló y lo que se ve puede estar vacío por eso). */
  error: boolean;
}

export const SIN_REPUESTOS: DatosDeRepuestos = { repuestos: [], movimientos: [], vehiculos: [] };

let estado: EstadoDeRepuestos = { ...SIN_REPUESTOS, listo: false, error: false };
const oyentes = new Set<() => void>();

const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
const instantanea = () => estado;
export const useRepuestos = (): EstadoDeRepuestos => useSyncExternalStore(suscribir, instantanea, instantanea);

export async function recargarRepuestos(): Promise<void> {
  try {
    const r = await api.get<DatosDeRepuestos>("/taller/repuestos");
    estado = { listo: true, error: false, repuestos: r.repuestos, movimientos: r.movimientos, vehiculos: r.vehiculos };
  } catch {
    estado = { ...estado, listo: true, error: true };
  }
  oyentes.forEach((f) => f());
}

async function escribir<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } finally {
    await recargarRepuestos();
  }
}

export const cargarRepuesto = (d: { nombre: string; condicion: CondicionDeRepuesto; cantidad: number; obs?: string }) =>
  escribir(() => api.post<{ id: number; cantidad: number }>("/taller/repuestos", d));

export const moverRepuesto = (d: { repuesto_id: number; tipo: "entra" | "sale"; cantidad: number; fecha: string; truck_id?: number; obs?: string }) =>
  escribir(() => api.post<{ ok: boolean }>("/taller/repuestos/movimiento", d));

export const editarRepuesto = (d: { id: number; nombre: string; obs: string }) => escribir(() => api.post<{ ok: boolean }>("/taller/repuestos/editar", d));
