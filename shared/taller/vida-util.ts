import type { ClaseDeEje } from "./disposicion";

/**
 * La vida útil de una cubierta y su color, según el eje donde está (pedido de Raúl del 5/12/2026).
 * Los límites son de la clase del eje de la posición ACTUAL; los km son siempre los totales de la cubierta (todos sus tramos más
 * los que ya traía). Verde hasta el primer límite inclusive, amarillo hasta el segundo inclusive, rojo pasado ese.
 * Todo en un solo lugar: si Raúl cambia un número, se cambia acá.
 */
export type ColorDeVida = "verde" | "ambar" | "rojo";

export interface LimitesDeVida {
  /** Hasta acá (inclusive) está verde. */
  verdeHasta: number;
  /** Hasta acá (inclusive) está amarillo; pasado esto, rojo. También es el 100 % del "% de uso". */
  rojoDesde: number;
}

export const LIMITES_DE_VIDA_KM: Record<ClaseDeEje, LimitesDeVida> = {
  traccion: { verdeHasta: 150_000, rojoDesde: 170_000 },
  resto: { verdeHasta: 100_000, rojoDesde: 140_000 },
};

export const NOMBRE_DE_CLASE: Record<ClaseDeEje, string> = {
  traccion: "Eje de tracción",
  resto: "Dirección, levante y remolques",
};

export function estadoPorKm(km: number, clase: ClaseDeEje): ColorDeVida {
  const l = LIMITES_DE_VIDA_KM[clase];
  return km > l.rojoDesde ? "rojo" : km > l.verdeHasta ? "ambar" : "verde";
}

/** El % de uso: los km sobre el límite rojo de la posición, entero. */
export const pctDeUsoPorKm = (km: number, clase: ClaseDeEje) => Math.round((km / LIMITES_DE_VIDA_KM[clase].rojoDesde) * 100);

/** Un tramo de un vehículo, para sacar con qué color salió: los km que hizo y la clase de su posición. */
export interface TramoParaColor {
  km: number;
  clase: ClaseDeEje;
}

/**
 * Los km totales y el color con el que salió cada tramo cerrado: los km acumulados hasta ahí (lo que ya traía más los tramos
 * anteriores y éste) contra los límites de la posición de ESE tramo.
 */
export function coloresAlSalir(tramos: TramoParaColor[], kmPrevios = 0): { kmAlSalir: number; color: ColorDeVida }[] {
  let acumulado = Math.max(0, Math.round(kmPrevios || 0));
  return tramos.map((t) => {
    acumulado += Math.max(0, Math.round(t.km));
    return { kmAlSalir: acumulado, color: estadoPorKm(acumulado, t.clase) };
  });
}

/**
 * El color de una cubierta que no está colocada: el que tenía al salir de su último tramo en un vehículo. Sin tramos, verde; si
 * trae km de antes (una usada sin recorrido en el sistema) y no se sabe en qué eje andaba, se miden con los límites más
 * exigentes (los de `resto`).
 */
export function colorAlSalirDelUltimo(tramos: TramoParaColor[], kmPrevios = 0): ColorDeVida {
  const salidas = coloresAlSalir(tramos, kmPrevios);
  if (salidas.length > 0) return salidas[salidas.length - 1].color;
  return estadoPorKm(Math.max(0, Math.round(kmPrevios || 0)), "resto");
}
