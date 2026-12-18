import type { Insumo } from "@shared/taller/insumos";

/** Una asignación de la base: qué modelo usa un camión para un tipo. */
export interface AsignacionDeModelo {
  truck_id: number;
  tipo: string;
  insumo_id: number;
}

/**
 * El otro modelo que ese camión ya usa PARA EL MISMO TIPO que `insumo`, o `undefined`. Es lo que hace que «Matrículas que lo usan»
 * avise «cambian de modelo»: un camión lleva UN modelo por tipo, así que sólo se pisa uno del mismo tipo (un filtro de aire exterior
 * no pisa al interior, ni un filtro de caja al de diferencial).
 */
export function modeloQueUsaDelMismoTipo(truckId: number, insumo: Pick<Insumo, "id" | "tipo">, asignaciones: readonly AsignacionDeModelo[], insumos: readonly Insumo[]): Insumo | undefined {
  const a = asignaciones.find((x) => x.truck_id === truckId && x.tipo === insumo.tipo && x.insumo_id !== insumo.id);
  return a ? insumos.find((i) => i.id === a.insumo_id) : undefined;
}
