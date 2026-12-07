/**
 * Para los tests de cubiertas que usan un remolque con km de siempre: le engancha un tractor "de mentira" cuyo tacógrafo es el mismo
 * número que el odómetro del remolque, desde el año 2000 y con el contador en 0 = tacógrafo 0. Así el km del tractor ES el km del
 * remolque (la conversión es la identidad) y el contador de hoy es `km`.
 */
export async function engancharConIdentidad(db: D1Database, remolqueId: number, km: number): Promise<number> {
  const t = await db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, ?, 0, 'disponible', 'camion')")
    .bind(`TRC ${remolqueId}`, km)
    .run();
  const tractorId = t.meta.last_row_id as number;
  await db.prepare("INSERT INTO enganches (remolque_id, tractor_id, desde, km_tractor_desde, km_equipo_desde) VALUES (?, ?, '2000-01-01', 0, 0)").bind(remolqueId, tractorId).run();
  return tractorId;
}
