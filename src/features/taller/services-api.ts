import { useSyncExternalStore } from "react";
import { ApiError, api } from "../../lib/api";
import { insumoQueCorresponde, type AsignacionDelCamion, type Insumo } from "@shared/taller/insumos";
import type { AccionDePosicion } from "@shared/taller/service-cubiertas";
import type { AccionHecha, ItemHecho, Service, TipoService, Vehiculo } from "@shared/taller/tipos";
import type { ItemDeServiceDb, ServiceDb } from "@shared/taller/services-db";
import { conHistoria } from "@shared/taller/componentes";

/**
 * Los services, los insumos (filtros y aceites con su stock), los mecánicos y qué insumo usa cada camión: todo vive en la base
 * (migración 0064). Esto es el almacén del navegador: lo trae, lo pasa a la forma que dibujan las pantallas y manda cada
 * cambio como una intención al servidor, que recalcula (y contesta 409 si otra persona se adelantó).
 */

export interface MecanicoDeLaBase {
  id: number;
  nombre: string;
  user_id: number | null;
  activo: number;
}

export interface AsignacionDeLaBase {
  truck_id: number;
  tipo: string;
  insumo_id: number;
}

export interface EstadoDeServices {
  listo: boolean;
  error: string | null;
  services: ServiceDb[];
  insumos: Insumo[];
  mecanicos: MecanicoDeLaBase[];
  asignaciones: AsignacionDeLaBase[];
}

let estado: EstadoDeServices = { listo: false, error: null, services: [], insumos: [], mecanicos: [], asignaciones: [] };
const oyentes = new Set<() => void>();

function poner(nuevo: Partial<EstadoDeServices>): void {
  estado = { ...estado, ...nuevo };
  oyentes.forEach((f) => f());
}

export const suscribirServices = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
export const instantaneaDeServices = () => estado;

export function useServices(): EstadoDeServices {
  return useSyncExternalStore(suscribirServices, instantaneaDeServices, instantaneaDeServices);
}

/** Trae todo lo de services. Si falla, lo dice sin borrar lo que ya había. */
export async function recargarServices(): Promise<void> {
  try {
    const [services, insumos, mecanicos, asignaciones] = await Promise.all([
      api.get<ServiceDb[]>("/taller/services"),
      api.get<Insumo[]>("/taller/insumos"),
      api.get<MecanicoDeLaBase[]>("/taller/mecanicos"),
      api.get<AsignacionDeLaBase[]>("/taller/asignaciones"),
    ]);
    poner({ listo: true, error: null, services, insumos, mecanicos, asignaciones });
  } catch (e) {
    poner({ error: e instanceof ApiError ? e.message : "No se pudieron cargar los services.", listo: estado.listo });
  }
}

// ── De la base a lo que dibujan las pantallas ──

const itemDePantalla = (i: ItemDeServiceDb): ItemHecho => ({
  seccion: i.seccion,
  sujeto: i.sujeto,
  pieza: i.pieza,
  accion: i.accion as AccionHecha,
  medida: i.medida ?? undefined,
  obs: i.obs,
  insumoId: i.insumo_id ?? undefined,
  cantidad: i.cantidad ?? undefined,
  fueraDelTipo: i.fuera_del_tipo === 1 || undefined,
});

export const serviceDePantalla = (s: ServiceDb): Service => ({
  id: `db-${s.id}`,
  dbId: s.id,
  version: s.version,
  cargaInicial: s.es_carga_inicial === 1,
  tipos: (s.tipos ? s.tipos.split(",") : []) as TipoService[],
  fecha: s.fecha,
  km: s.km,
  chofer: s.chofer,
  mecanico: s.mecanico,
  mecanicos: s.mecanicos.map((m) => m.nombre),
  obs: s.obs,
  items: s.items.map(itemDePantalla),
  costo: s.costo,
});

/** El vehículo con los services que dice la base (los suyos: por id de camión). Los vehículos sin id quedan como están. */
export function conLosServicesDeLaBase(v: Vehiculo, e: EstadoDeServices = estado): Vehiculo {
  if (v.id == null) return v;
  const propios = e.services.filter((s) => s.truck_id === v.id).map(serviceDePantalla);
  // Los componentes salen de lo que dicen los services (SCAL-236): la última reparación de cada pieza y su último control.
  return { ...v, services: propios, componentes: conHistoria(v.componentes, propios) };
}

/** Lo que usa cada camión, por tipo de insumo, para `insumoQueCorresponde`. */
export function asignacionDe(truckId: number | undefined, e: EstadoDeServices = estado): AsignacionDelCamion {
  if (truckId == null) return {};
  return Object.fromEntries(e.asignaciones.filter((a) => a.truck_id === truckId).map((a) => [a.tipo, a.insumo_id]));
}

export const insumoDeLaPieza = (pieza: string, truckId: number | undefined, e: EstadoDeServices = estado) =>
  insumoQueCorresponde(pieza, asignacionDe(truckId, e), e.insumos);

// ── De la pantalla a la base ──

export interface Aviso {
  avisos: string[];
}

async function escribir<T>(hacer: () => Promise<T>): Promise<T> {
  try {
    const r = await hacer();
    await recargarServices();
    return r;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) await recargarServices();
    throw e;
  }
}

/** Lo que manda la pantalla de un service: la intención (el servidor valida y calcula el descuento). */
export interface EntradaDeServicePantalla {
  truck_id: number;
  fecha: string;
  km: number;
  tipos: string[];
  mecanico_id?: number | null;
  mecanico_texto?: string;
  /** Los que hicieron el trabajo (de la lista, `{ id }`, o escritos, `{ texto }`); el primero es el de siempre. */
  mecanicos?: ({ id: number } | { texto: string })[];
  driver_id?: number | null;
  chofer_texto?: string;
  obs?: string;
  es_carga_inicial?: boolean;
  /** Lo marcado en el dibujo de cubiertas: el servidor lo valida y lo escribe junto con el service. */
  cubiertas?: AccionDePosicion[];
  items: {
    seccion: string;
    sujeto?: string;
    pieza: string;
    accion: AccionHecha;
    medida?: string;
    obs?: string;
    insumo_id?: number | null;
    cantidad?: number | null;
    fuera_del_tipo?: boolean;
    /** Una pieza nueva que sale del stock de Repuestos (y cuántas): se descuenta en el mismo guardado. */
    repuesto_id?: number;
    repuesto_cantidad?: number;
  }[];
}

export const crearServiceEnLaBase = (s: EntradaDeServicePantalla) => escribir(() => api.post<{ id: number; avisos: string[] }>("/taller/services", s));
export const editarServiceEnLaBase = (id: number, version: number, s: EntradaDeServicePantalla) =>
  escribir(() => api.patch<{ id: number; avisos: string[] }>(`/taller/services/${id}`, { ...s, version }));
export const borrarServiceDeLaBase = (id: number, version: number) => escribir(() => api.del<{ id: number }>(`/taller/services/${id}?version=${version}`));

export const crearMecanico = (nombre: string) => escribir(() => api.post<MecanicoDeLaBase>("/taller/mecanicos", { nombre }));
export const editarMecanico = (id: number, cambios: { nombre?: string; activo?: boolean }) =>
  escribir(() => api.patch<MecanicoDeLaBase>(`/taller/mecanicos/${id}`, cambios));

/** `precio_usd`: sólo lo manda quien edita precios; `null` borra el precio, sin la clave no se toca. */
export const crearInsumo = (d: { tipo: string; marca: string; modelo: string; precio_usd?: number | null }) => escribir(() => api.post<Insumo>("/taller/insumos", d));
export const editarInsumo = (id: number, cambios: { marca?: string; modelo?: string; activo?: boolean; precio_usd?: number | null; tipos_extra?: string[] }) => escribir(() => api.patch<Insumo>(`/taller/insumos/${id}`, cambios));
export const moverStockDeInsumo = (id: number, m: { tipo: "compra" | "ajuste"; cantidad: number; fecha?: string; obs?: string; precio_usd?: number | null }) =>
  escribir(() => api.post<Insumo>(`/taller/insumos/${id}/movimientos`, m));
/** «Pasar a otro modelo»: resta en `id` y suma en `hacia` (dos ajustes en un solo paso, en el servidor). */
export const pasarStockDeInsumo = (id: number, p: { hacia: number; cantidad: number; obs: string }) =>
  escribir(() => api.post<{ desde: Insumo; hacia: Insumo }>(`/taller/insumos/${id}/pasar`, p));
export const movimientosDelInsumo = (id: number) =>
  api.get<{ id: number; fecha: string; cantidad: number; obs: string; service_id: number | null; truck_id: number | null; precio_usd?: number | null }[]>(`/taller/insumos/${id}/movimientos`);

/** Deja las matrículas que usan este modelo igual a la lista (las que ya tenían otro modelo de ese tipo pasan a este). */
export const asignarCamionesAlModelo = (insumoId: number, truckIds: number[], tipo?: string) =>
  escribir(() => api.put<{ cambiaron: { truck_id: number; antes: number }[] }>(`/taller/insumos/${insumoId}/camiones`, { truck_ids: truckIds, ...(tipo ? { tipo } : {}) }));

export const guardarInsumosDelCamion = (truckId: number, asignaciones: { tipo: string; insumo_id: number | null }[]) =>
  escribir(() => api.put<unknown>(`/taller/camiones/${truckId}/insumos`, { asignaciones }));

export const guardarIntervaloDeService = (truckId: number, km: number | null) => api.put<unknown>(`/trucks/${truckId}/intervalo-service`, { intervalo_service_km: km });
