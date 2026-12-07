import { planearEquipo, type CamionParaEquipo, type EstadoDeEquipos, type IntencionDeEquipo, type PlanDeEquipo } from "../../shared/taller/equipos";
import { ErrorDePlan, MENSAJE_DE_CONCURRENCIA } from "../../shared/taller/cubiertas-plan";
import { listarEnganches, porRemolque } from "./enganches";
import { CANDADO_VACIO, comoConflicto } from "./taller-cubiertas";

/**
 * Equipos (migración 0067): qué tractor lleva a qué remolque. Igual que las cubiertas, toda escritura es UN solo `db.batch` que arranca
 * con un candado: si el enganche que el usuario vio ya no es el abierto, el batch entero se deshace con un 409.
 */

async function estadoDeEquipos(db: D1Database): Promise<EstadoDeEquipos> {
  const [{ results: camiones }, enganches] = await Promise.all([
    db.prepare("SELECT id, plate, clase FROM trucks").all<{ id: number; plate: string; clase: string | null }>(),
    listarEnganches(db),
  ]);
  const flota = new Map<number, CamionParaEquipo>((camiones ?? []).map((t) => [t.id, { id: t.id, patente: t.plate, clase: t.clase ?? "camion" }]));
  const agrupados = porRemolque(enganches);
  const abiertos = enganches.filter((e) => e.hasta == null);
  return {
    camion: (id) => flota.get(id),
    enganchesDe: (remolqueId) => agrupados.get(remolqueId) ?? [],
    abiertoDelTractor: (tractorId) => abiertos.find((e) => e.tractor_id === tractorId),
  };
}

/** El candado de equipos: el enganche abierto del remolque y el del tractor tienen que seguir siendo los que el usuario vio. */
function candadoDeEquipo(db: D1Database, plan: PlanDeEquipo): D1PreparedStatement {
  const v = plan.vistos;
  const condiciones: string[] = [];
  const valores: unknown[] = [];
  const abierto = (columna: "remolque_id" | "tractor_id", id: number, visto: number | null) => {
    if (visto == null) condiciones.push(`NOT EXISTS (SELECT 1 FROM enganches WHERE ${columna} = ? AND hasta IS NULL)`);
    else condiciones.push(`EXISTS (SELECT 1 FROM enganches WHERE id = ? AND ${columna} = ? AND hasta IS NULL)`);
    valores.push(...(visto == null ? [id] : [visto, id]));
  };
  abierto("remolque_id", v.remolque_id, v.abierto_del_remolque);
  if (v.tractor_id != null) abierto("tractor_id", v.tractor_id, v.abierto_del_tractor);
  return db.prepare(`INSERT INTO taller_candado (ok) SELECT CASE WHEN ${condiciones.join(" AND ")} THEN 1 ELSE 0 END`).bind(...valores);
}

/** Planea y ejecuta un enganche, un cambio de equipo o un desenganche. Devuelve el plan (con sus avisos). */
export async function aplicarEquipo(db: D1Database, intencion: IntencionDeEquipo, usuarioId: number | null): Promise<PlanDeEquipo> {
  const plan = planearEquipo(await estadoDeEquipos(db), intencion);
  const sentencias: D1PreparedStatement[] = [candadoDeEquipo(db, plan)];
  for (const c of plan.cerrar) {
    sentencias.push(db.prepare("UPDATE enganches SET hasta = ?, km_tractor_hasta = ? WHERE id = ? AND hasta IS NULL").bind(c.hasta, c.km_tractor_hasta, c.id));
  }
  if (plan.abrir) {
    const a = plan.abrir;
    sentencias.push(
      db
        .prepare("INSERT INTO enganches (remolque_id, tractor_id, desde, km_tractor_desde, km_equipo_desde, created_by) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(a.remolque_id, a.tractor_id, a.desde, a.km_tractor_desde, a.km_equipo_desde, usuarioId),
    );
  }
  sentencias.push(db.prepare(CANDADO_VACIO));
  try {
    await db.batch(sentencias);
  } catch (e) {
    throw comoConflicto(e) ?? (/uq_enganche_abierto/i.test(String((e as Error)?.message ?? e)) ? new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA) : e);
  }
  return plan;
}

export interface OdometroConocido {
  km: number;
  /** El día de esa lectura (puede no ser el pedido). */
  fecha: string;
  fuente: "surtida" | "lectura" | "hoy";
}

/**
 * El tacógrafo conocido de un tractor en una fecha, para precargar el diálogo de equipos: la última surtida o lectura de ese día o
 * anterior; si no hay, la más cercana posterior; y si no hay nada, el odómetro de hoy del camión.
 */
export async function odometroConocido(db: D1Database, truckId: number, fecha: string): Promise<OdometroConocido | null> {
  const fila = async (cuando: "<=" | ">", orden: "DESC" | "ASC") =>
    await db
      .prepare(
        `SELECT km, dia, fuente FROM (
           SELECT odometer_km AS km, date(logged_at) AS dia, 'surtida' AS fuente FROM fuel_logs WHERE truck_id = ? AND odometer_km > 0
           UNION ALL
           SELECT kilometraje AS km, date(tomada_at) AS dia, 'lectura' AS fuente FROM lecturas_odometro WHERE truck_id = ? AND kilometraje > 0
         ) WHERE dia ${cuando} ? ORDER BY dia ${orden}, km ${orden} LIMIT 1`,
      )
      .bind(truckId, truckId, fecha)
      .first<{ km: number; dia: string; fuente: "surtida" | "lectura" }>();
  const f = (await fila("<=", "DESC")) ?? (await fila(">", "ASC"));
  if (f) return { km: f.km, fecha: f.dia, fuente: f.fuente };
  const hoy = await db.prepare("SELECT odometer_km AS km, odometer_at AS dia FROM trucks WHERE id = ?").bind(truckId).first<{ km: number | null; dia: string | null }>();
  return hoy?.km ? { km: hoy.km, fecha: (hoy.dia ?? "").slice(0, 10), fuente: "hoy" } : null;
}
