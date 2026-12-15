import { codigoCoincideConLaBusqueda } from "@shared/taller/codigo-cubierta";
import type { CubiertaBaja, RecorridoDeCubierta } from "@shared/taller/movimientos";
import { cubiertasPorPosicion, type CubiertaEnStock, type Estado, type Vehiculo } from "@shared/taller/tipos";
import { comparable } from "./patentes";
import { recorridoDeBaja, recorridoEnStock, recorridoEnVehiculo } from "./RecorridoDeCubierta";

/**
 * Gomería: todas las cubiertas en una sola lista (puestas, en el depósito y dadas de baja), armada con lo que ya trae la
 * flota, el stock y las bajas. Sólo para encontrar y mirar; no escribe nada.
 */

export type FiltroDeGomeria = "todas" | "puestas" | "stock" | "bajas" | "por_cambiar";

export interface FilaDeGomeria {
  clave: string;
  lugar: "puesta" | "stock" | "baja";
  codigo?: string;
  modeloId: string;
  /** Sólo las puestas: la matrícula y la posición donde están (en la baja, de donde salió). */
  patente?: string;
  posicion?: number;
  /** Sólo las puestas llevan color: verde, amarillo o rojo. */
  color?: Estado;
  /** "En stock (nueva)" / "En stock (usada)" / "Baja: motivo · fecha"; vacío en las puestas (ahí va la matrícula). */
  textoDeStock?: string;
  motivoDeBaja?: string;
  fechaDeBaja?: string;
  /** Km en total, incluidos los que ya traía. */
  totalKm: number;
  recorrido: RecorridoDeCubierta;
  precioUsd?: number;
  terminada: boolean;
  titulo: string;
}

export function filasDeGomeria(flota: readonly Vehiculo[], stock: readonly CubiertaEnStock[], bajas: readonly CubiertaBaja[]): FilaDeGomeria[] {
  const puestas: FilaDeGomeria[] = [];
  for (const v of flota) {
    for (const item of cubiertasPorPosicion(v)) {
      const c = item.cubierta;
      if (!c) continue;
      const recorrido = recorridoEnVehiculo(v, c);
      puestas.push({
        clave: `puesta-${c.uid ?? `${v.patente}-${c.numero}`}`,
        lugar: "puesta",
        codigo: c.codigo,
        modeloId: c.modeloId,
        patente: v.patente,
        posicion: c.numero,
        color: item.estado ?? undefined,
        totalKm: recorrido.totalKm,
        recorrido,
        precioUsd: c.precioUsd,
        terminada: false,
        titulo: "Recorrido de la cubierta",
      });
    }
  }
  puestas.sort((a, b) => (a.patente ?? "").localeCompare(b.patente ?? "") || (a.posicion ?? 0) - (b.posicion ?? 0));

  const delStock: FilaDeGomeria[] = stock.map((s) => {
    const recorrido = recorridoEnStock(s);
    return {
      clave: `stock-${s.uid ?? s.codigo}`,
      lugar: "stock",
      codigo: s.codigo || undefined,
      modeloId: s.modeloId,
      textoDeStock: s.estado === "nueva" ? "En stock (nueva)" : "En stock (usada)",
      totalKm: recorrido.totalKm,
      recorrido,
      precioUsd: s.precioUsd,
      terminada: false,
      titulo: "Recorrido de la cubierta",
    };
  });

  const dadasDeBaja: FilaDeGomeria[] = bajas.map((b) => {
    const recorrido = recorridoDeBaja(b);
    return {
      clave: `baja-${b.uid}`,
      lugar: "baja",
      codigo: b.codigo,
      modeloId: b.modeloId,
      patente: b.patente === "—" ? undefined : b.patente,
      posicion: b.posicion || undefined,
      motivoDeBaja: b.motivo,
      fechaDeBaja: b.fecha,
      totalKm: recorrido.totalKm,
      recorrido,
      precioUsd: b.precioUsd,
      terminada: true,
      titulo: "Recorrido de la cubierta dada de baja",
    };
  });

  return [...puestas, ...delStock, ...dadasDeBaja];
}

/** Las puestas en rojo y en amarillo (las que hay que cambiar o mirar). */
export const esPorCambiar = (f: FilaDeGomeria) => f.lugar === "puesta" && (f.color === "rojo" || f.color === "ambar");

export interface CuentaDeGomeria {
  todas: number;
  puestas: number;
  stock: number;
  bajas: number;
  por_cambiar: number;
}

export function contarGomeria(filas: readonly FilaDeGomeria[]): CuentaDeGomeria {
  return {
    todas: filas.length,
    puestas: filas.filter((f) => f.lugar === "puesta").length,
    stock: filas.filter((f) => f.lugar === "stock").length,
    bajas: filas.filter((f) => f.lugar === "baja").length,
    por_cambiar: filas.filter(esPorCambiar).length,
  };
}

/** Por código ("TSM 01", "tsm1", "01") o por matrícula ("4325", "GTP 4325"); vacío trae todas. */
export function coincideConLaBusqueda(f: FilaDeGomeria, busqueda: string): boolean {
  const buscado = comparable(busqueda);
  if (buscado === "") return true;
  if (codigoCoincideConLaBusqueda(f.codigo, busqueda)) return true;
  return f.patente != null && comparable(f.patente).includes(buscado);
}

/**
 * Aplica el filtro y la búsqueda. El orden de entrada se respeta (puestas por matrícula y posición, después el stock y al final
 * las bajas); «por cambiar» va de la más gastada a la menos.
 */
export function listaDeGomeria(filas: readonly FilaDeGomeria[], filtro: FiltroDeGomeria, busqueda: string): FilaDeGomeria[] {
  const donde = (f: FilaDeGomeria) =>
    filtro === "todas" ||
    (filtro === "puestas" && f.lugar === "puesta") ||
    (filtro === "stock" && f.lugar === "stock") ||
    (filtro === "bajas" && f.lugar === "baja") ||
    (filtro === "por_cambiar" && esPorCambiar(f));
  const lista = filas.filter((f) => donde(f) && coincideConLaBusqueda(f, busqueda));
  // Los umbrales dependen de la clase de eje: una roja de dirección puede tener menos km que una amarilla de tracción.
  // Por eso primero va el color (rojo antes que amarillo) y, dentro de cada color, la más gastada.
  const pesoDelColor = (f: FilaDeGomeria) => (f.color === "rojo" ? 0 : 1);
  return filtro === "por_cambiar" ? [...lista].sort((a, b) => pesoDelColor(a) - pesoDelColor(b) || b.totalKm - a.totalKm) : lista;
}
