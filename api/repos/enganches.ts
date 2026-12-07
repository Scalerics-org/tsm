import { kmDeEquipoHoy, type Enganche } from "../../shared/taller/equipos";

/**
 * Lectura de los enganches (migración 0067) y la cuenta que le cambia el "odómetro de hoy" a un remolque: en vez de su `odometer_km`
 * (que es 0, no tiene tacógrafo) vale el contador de equipo. Es el ÚNICO lugar donde eso se decide; el resto del Taller sigue
 * usando "el odómetro del vehículo" sin saber si es un tractor o un remolque.
 */

export async function listarEnganches(db: D1Database): Promise<Enganche[]> {
  const { results } = await db
    .prepare("SELECT id, remolque_id, tractor_id, desde, km_tractor_desde, km_equipo_desde, hasta, km_tractor_hasta FROM enganches ORDER BY desde, id")
    .all<Enganche>();
  return results ?? [];
}

/** Los enganches agrupados por remolque, para las cuentas de km. */
export const porRemolque = (enganches: readonly Enganche[]): Map<number, Enganche[]> => {
  const m = new Map<number, Enganche[]>();
  for (const e of enganches) m.set(e.remolque_id, [...(m.get(e.remolque_id) ?? []), e]);
  return m;
};

/** La flota con el odómetro de hoy de cada REMOLQUE puesto en su contador de equipo. Los demás vehículos quedan igual. */
export function conKmDeEquipo<T extends { id: number; clase?: string | null; odometer_km: number | null }>(flota: readonly T[], enganches: readonly Enganche[]): T[] {
  const tacografo = new Map(flota.map((t) => [t.id, t.odometer_km ?? 0]));
  const deCada = porRemolque(enganches);
  return flota.map((t) => (t.clase === "remolque" ? { ...t, odometer_km: kmDeEquipoHoy(deCada.get(t.id) ?? [], (id) => tacografo.get(id)) } : t));
}
