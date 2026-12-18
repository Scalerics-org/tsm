import { tipoDeInsumo, type Insumo } from "@shared/taller/insumos";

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

/** "caja" / "diferencial": el nombre corto de un tipo de filtro para decir para qué se usa un modelo. */
export const nombreCortoDelTipo = (tipoId: string): string => (tipoDeInsumo(tipoId)?.nombre ?? tipoId).replace(/^Filtro de /, "").toLowerCase();

/**
 * Los camiones que usan un modelo, de TODOS los tipos para los que sirve, sin repetir matrícula. Un camión que lo usa para más de un
 * tipo (caja y diferencial) sale una sola vez, con todos sus tipos.
 */
export function camionesDelModelo(insumoId: number, asignaciones: readonly AsignacionDeModelo[]): { truck_id: number; tipos: string[] }[] {
  const porCamion = new Map<number, string[]>();
  for (const a of asignaciones) if (a.insumo_id === insumoId) porCamion.set(a.truck_id, [...(porCamion.get(a.truck_id) ?? []), a.tipo]);
  return [...porCamion].map(([truck_id, tipos]) => ({ truck_id, tipos: tipos.sort() }));
}

/** «GTP 4382 (diferencial)»: la patente con para qué la usa, sólo si el modelo sirve para más de un tipo; si no, la patente sola. */
export function patenteConUso(patente: string, tipos: readonly string[], insumo: Pick<Insumo, "tipos_extra">): string {
  if ((insumo.tipos_extra ?? []).length === 0) return patente;
  return `${patente} (${tipos.map(nombreCortoDelTipo).join(" y ")})`;
}
