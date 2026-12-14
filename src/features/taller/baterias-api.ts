import { useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { SIN_BATERIAS, type DatosDeBaterias } from "./baterias-vista";

/**
 * Las baterías del Taller (migración 0069), de la base. Almacén del navegador como el de los equipos: trae todo de una vez
 * (`GET /api/taller/baterias`: pocas filas) y manda cada cambio como una intención al servidor; después vuelve a traer.
 */

export interface EstadoDeBaterias extends DatosDeBaterias {
  listo: boolean;
}

let estado: EstadoDeBaterias = { ...SIN_BATERIAS, listo: false };
const oyentes = new Set<() => void>();

const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
const instantanea = () => estado;
export const useBaterias = (): EstadoDeBaterias => useSyncExternalStore(suscribir, instantanea, instantanea);

/** Trae las baterías. Si falla no rompe nada: la ficha dice que no se pudieron leer y la Flota no marca nada. */
export async function recargarBaterias(): Promise<void> {
  try {
    const r = await api.get<DatosDeBaterias>("/taller/baterias");
    estado = { listo: true, modelos: r.modelos, baterias: r.baterias, puestas: r.puestas, vehiculos: r.vehiculos };
  } catch {
    estado = { ...estado, listo: true };
  }
  oyentes.forEach((f) => f());
}

async function escribir<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } finally {
    await recargarBaterias();
  }
}

export const crearModeloDeBateria = (d: { marca: string; modelo: string; amperes: number; garantia_meses: number }) =>
  escribir(() => api.post<{ id: number }>("/taller/baterias/modelos", d));

export const cargarBaterias = (d: { modelo_id: number; cantidad: number; codigo?: string; fecha_compra?: string; proveedor?: string; precio_usd?: number }) =>
  escribir(() => api.post<{ cargadas: number }>("/taller/baterias", d));

export interface PedidoDePoner {
  bateria_id: number;
  truck_id: number;
  posicion: number;
  fecha: string;
  version: number;
  donde?: string;
  mecanico_id?: number;
  mecanico_texto?: string;
  driver_id?: number;
  chofer_texto?: string;
}
export const ponerBateria = (p: PedidoDePoner) => escribir(() => api.post<{ ok: boolean }>("/taller/baterias/poner", p));

/** Una batería que ya está puesta y nunca pasó por Stock: un solo guardado (el modelo, si es nuevo, la batería y la puesta). */
export interface PedidoDeYaPuesta {
  modelo_id?: number;
  modelo_nuevo?: { marca: string; modelo: string; amperes: number; garantia_meses: number };
  truck_id: number;
  posicion: number;
  fecha: string;
  codigo?: string;
  fecha_compra?: string;
  precio_usd?: number;
  donde?: string;
  mecanico_id?: number;
  mecanico_texto?: string;
  driver_id?: number;
  chofer_texto?: string;
}
export const cargarBateriaYaPuesta = (p: PedidoDeYaPuesta) => escribir(() => api.post<{ ok: boolean }>("/taller/baterias/ya-puesta", p));

export interface PedidoDeSalida {
  bateria_id: number;
  fecha: string;
  version: number;
  motivo?: string;
}
export const sacarBateria = (p: PedidoDeSalida) => escribir(() => api.post<{ ok: boolean }>("/taller/baterias/sacar", { ...p, destino: "stock" }));
export const darDeBajaLaBateria = (p: PedidoDeSalida) => escribir(() => api.post<{ ok: boolean }>("/taller/baterias/baja", p));

export const cambiarCantidadDeBaterias = (truck_id: number, cantidad: number) => escribir(() => api.post<{ cantidad: number }>("/taller/baterias/cantidad", { truck_id, cantidad }));
