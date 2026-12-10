import {
  cantidadDeBaterias,
  garantiaDeLaBateria,
  peorEstado,
  type EstadoDeBateria,
  type EstadoDeGarantia,
  type GarantiaDeBateria,
} from "@shared/taller/baterias";

/**
 * Lo que las pantallas de baterías muestran, calculado de lo que trae `GET /api/taller/baterias`. Sin React: se prueba suelto.
 * El precio (`precio_usd`) sólo viene para admin, mecánico y lector.
 */

export interface ModeloDeBateria {
  id: number;
  marca: string;
  modelo: string;
  amperes: number;
  garantia_meses: number;
  activo: number;
}

export interface BateriaDeLaBase {
  id: number;
  modelo_id: number;
  codigo: string | null;
  fecha_compra: string | null;
  proveedor: string;
  precio_usd?: number | null;
  estado: EstadoDeBateria;
  obs: string;
  version: number;
}

export interface PuestaDeLaBase {
  id: number;
  bateria_id: number;
  truck_id: number;
  posicion: number;
  desde: string;
  hasta: string | null;
  donde: string;
  mecanico_id: number | null;
  mecanico_texto: string | null;
  mecanico_nombre: string | null;
  driver_id: number | null;
  chofer_texto: string | null;
  chofer_nombre: string | null;
  destino_salida: "stock" | "baja" | null;
  motivo: string;
}

export interface VehiculoDeBaterias {
  id: number;
  plate: string;
  clase: string | null;
  baterias_cantidad: number | null;
}

export interface DatosDeBaterias {
  modelos: ModeloDeBateria[];
  baterias: BateriaDeLaBase[];
  puestas: PuestaDeLaBase[];
  vehiculos: VehiculoDeBaterias[];
}

export const SIN_BATERIAS: DatosDeBaterias = { modelos: [], baterias: [], puestas: [], vehiculos: [] };

export const nombreDelModelo = (m: Pick<ModeloDeBateria, "marca" | "modelo" | "amperes"> | undefined): string =>
  m ? `${m.marca}${m.modelo ? ` ${m.modelo}` : ""} · ${m.amperes} A` : "Modelo desconocido";

/** La garantía de una batería: desde la compra o, si no hay, desde que se puso. */
export function garantiaDe(d: DatosDeBaterias, b: BateriaDeLaBase, puestaDesde: string | null, hoy: string): GarantiaDeBateria | null {
  const m = d.modelos.find((x) => x.id === b.modelo_id);
  return garantiaDeLaBateria({ fecha_compra: b.fecha_compra, garantia_meses: m?.garantia_meses ?? 18 }, puestaDesde, hoy);
}

export interface PosicionDeBateria {
  posicion: number;
  /** La batería puesta ahora ahí (null = vacía). */
  puesta: PuestaDeLaBase | null;
  bateria: BateriaDeLaBase | null;
  modelo: ModeloDeBateria | undefined;
  garantia: GarantiaDeBateria | null;
}

export interface BateriasDelVehiculo {
  cantidad: number;
  posiciones: PosicionDeBateria[];
  /** Lo que pasó antes en este vehículo (períodos cerrados), lo más reciente primero. */
  historia: PuestaDeLaBase[];
  /** El peor aviso de las puestas ahora (null si no lleva ninguna). */
  peor: EstadoDeGarantia | null;
}

export function bateriasDelVehiculo(d: DatosDeBaterias, truckId: number, hoy: string): BateriasDelVehiculo {
  const v = d.vehiculos.find((x) => x.id === truckId);
  const cantidad = cantidadDeBaterias(v?.clase, v?.baterias_cantidad);
  const delVehiculo = d.puestas.filter((p) => p.truck_id === truckId);
  const posiciones: PosicionDeBateria[] = Array.from({ length: cantidad }, (_, i) => {
    const posicion = i + 1;
    const puesta = delVehiculo.find((p) => p.hasta == null && p.posicion === posicion) ?? null;
    const bateria = puesta ? (d.baterias.find((b) => b.id === puesta.bateria_id) ?? null) : null;
    return { posicion, puesta, bateria, modelo: bateria ? d.modelos.find((m) => m.id === bateria.modelo_id) : undefined, garantia: bateria ? garantiaDe(d, bateria, puesta!.desde, hoy) : null };
  });
  // Una puesta abierta en una posición que ya no cuenta (se bajó la cantidad con una puesta arriba no se permite, pero por las dudas) igual avisa.
  const abiertas = delVehiculo.filter((p) => p.hasta == null);
  const garantias = abiertas.flatMap((p) => {
    const b = d.baterias.find((x) => x.id === p.bateria_id);
    const g = b ? garantiaDe(d, b, p.desde, hoy) : null;
    return g ? [g.estado] : [];
  });
  return {
    cantidad,
    posiciones,
    historia: delVehiculo.filter((p) => p.hasta != null).sort((a, b) => (b.hasta ?? "").localeCompare(a.hasta ?? "") || b.id - a.id),
    peor: peorEstado(garantias),
  };
}

/** Lo que marca la Flota: sólo si alguna batería está en ámbar o en rojo (verde no marca nada). */
export function marcaDeLaFlota(d: DatosDeBaterias, truckId: number, hoy: string): "ambar" | "rojo" | null {
  const peor = bateriasDelVehiculo(d, truckId, hoy).peor;
  return peor === "ambar" || peor === "rojo" ? peor : null;
}

const DIA_MS = 86_400_000;
const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA_MS);

/** La garantía dicha en una frase: «En garantía hasta el…», «Vence el … (faltan 20 días)», «Vencida el … (hace 3 días)». */
export function textoDeGarantia(g: GarantiaDeBateria, hoy: string, fmt: (iso: string) => string): string {
  if (g.estado === "rojo") return `Garantía vencida el ${fmt(g.vence)} (hace ${plural(dias(g.vence, hoy))})`;
  if (g.estado === "ambar") {
    const faltan = dias(hoy, g.vence);
    return faltan === 0 ? `La garantía vence hoy (${fmt(g.vence)})` : `La garantía vence el ${fmt(g.vence)} (faltan ${plural(faltan)})`;
  }
  return `En garantía hasta el ${fmt(g.vence)}`;
}

const plural = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
