import { ErrorDePlan } from "../../shared/taller/cubiertas-plan";
import {
  MENSAJE_REPUESTO_CAMBIO,
  planearAlta,
  planearEdicion,
  planearMovimiento,
  type CondicionDeRepuesto,
} from "../../shared/taller/repuestos";
import { CANDADO_VACIO } from "./taller-cubiertas";

/**
 * Los repuestos del Taller (migración 0071). Toda escritura compuesta es UN solo `db.batch`; la salida arranca con un candado
 * (`taller_candado`) que comprueba la existencia en la misma base: si alguien sacó antes lo que el usuario vio, el batch se deshace con 409.
 */

export interface RepuestoFila {
  id: number;
  nombre: string;
  condicion: CondicionDeRepuesto;
  obs: string;
  existencia: number;
}

export interface MovimientoFila {
  id: number;
  repuesto_id: number;
  fecha: string;
  cantidad: number;
  truck_id: number | null;
  /** La matrícula, si la salida fue para un vehículo de la lista. */
  matricula: string | null;
  obs: string;
}

/** Todo lo que necesita la pantalla, de una vez (son pocos renglones): los repuestos con su existencia y la historia de cada uno. */
export async function listarRepuestos(db: D1Database) {
  const [repuestos, movimientos, vehiculos] = await Promise.all([
    db
      .prepare(
        `SELECT r.id, r.nombre, r.condicion, r.obs, COALESCE(SUM(m.cantidad), 0) AS existencia
           FROM repuestos r LEFT JOIN repuesto_movimientos m ON m.repuesto_id = r.id
          GROUP BY r.id ORDER BY r.nombre COLLATE NOCASE, r.condicion`,
      )
      .all<RepuestoFila>(),
    db
      .prepare(
        `SELECT m.id, m.repuesto_id, m.fecha, m.cantidad, m.truck_id, t.plate AS matricula, m.obs
           FROM repuesto_movimientos m LEFT JOIN trucks t ON t.id = m.truck_id
          ORDER BY m.fecha DESC, m.id DESC`,
      )
      .all<MovimientoFila>(),
    // Las matrículas para elegir a qué vehículo salió una pieza.
    db.prepare("SELECT id, plate FROM trucks ORDER BY plate").all<{ id: number; plate: string }>(),
  ]);
  return { repuestos: repuestos.results ?? [], movimientos: movimientos.results ?? [], vehiculos: vehiculos.results ?? [] };
}

function comoConflicto(e: unknown): ErrorDePlan | null {
  const texto = e instanceof Error ? `${e.message} ${(e as { cause?: { message?: string } }).cause?.message ?? ""}` : String(e);
  if (/uq_repuestos_nombre_condicion|repuestos\.nombre_clave/i.test(texto)) return new ErrorDePlan(409, "Ya hay un repuesto con ese nombre y esa condición.");
  if (/CHECK constraint failed|UNIQUE constraint failed/i.test(texto)) return new ErrorDePlan(409, MENSAJE_REPUESTO_CAMBIO);
  return null;
}

async function correr(db: D1Database, sentencias: D1PreparedStatement[]): Promise<void> {
  try {
    await db.batch(sentencias);
  } catch (e) {
    throw comoConflicto(e) ?? e;
  }
}

/** Alta: si ya hay uno con el mismo nombre (sin mayúsculas ni espacios de más) y la misma condición, SUMA; si no, lo crea. Todo en un batch. */
export async function darDeAltaRepuesto(db: D1Database, b: Record<string, unknown>, hoy: string, usuarioId: number | null) {
  const a = planearAlta(b, hoy);
  await correr(db, [
    db.prepare("INSERT OR IGNORE INTO repuestos (nombre, nombre_clave, condicion, obs, created_by) VALUES (?, ?, ?, ?, ?)").bind(a.nombre, a.clave, a.condicion, a.obs, usuarioId),
    db
      .prepare(
        `INSERT INTO repuesto_movimientos (repuesto_id, fecha, cantidad, obs, created_by)
         SELECT id, ?, ?, ?, ? FROM repuestos WHERE nombre_clave = ? AND condicion = ?`,
      )
      .bind(a.fecha, a.cantidad, a.obs, usuarioId, a.clave, a.condicion),
  ]);
  const fila = await db.prepare("SELECT id FROM repuestos WHERE nombre_clave = ? AND condicion = ?").bind(a.clave, a.condicion).first<{ id: number }>();
  return { id: fila!.id, cantidad: a.cantidad };
}

/** Una entrada o una salida. La salida no puede dejar la existencia por debajo de cero, ni siquiera si dos la piden a la vez. */
export async function moverRepuesto(db: D1Database, b: Record<string, unknown>, hoy: string, usuarioId: number | null) {
  const id = typeof b.repuesto_id === "number" ? b.repuesto_id : -1;
  const actual = await db.prepare("SELECT COALESCE(SUM(cantidad), 0) AS n FROM repuesto_movimientos WHERE repuesto_id = ?").bind(id).first<{ n: number }>();
  const existe = await db.prepare("SELECT 1 AS x FROM repuestos WHERE id = ?").bind(id).first();
  const m = planearMovimiento(b, hoy, existe ? (actual?.n ?? 0) : undefined);
  if (m.truck_id != null && !(await db.prepare("SELECT 1 AS x FROM trucks WHERE id = ?").bind(m.truck_id).first())) {
    throw new ErrorDePlan(400, "La matrícula elegida no existe.");
  }
  await correr(db, [
    // Con una salida, vuelve a comprobar la existencia en la misma base antes de escribir.
    db
      .prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN (SELECT COALESCE(SUM(cantidad), 0) FROM repuesto_movimientos WHERE repuesto_id = ?) + ? >= 0 THEN 1 ELSE 0 END")
      .bind(m.repuesto_id, m.cantidad),
    db.prepare("INSERT INTO repuesto_movimientos (repuesto_id, fecha, cantidad, truck_id, obs, created_by) VALUES (?, ?, ?, ?, ?, ?)").bind(m.repuesto_id, m.fecha, m.cantidad, m.truck_id, m.obs, usuarioId),
    db.prepare(CANDADO_VACIO),
  ]);
  return m;
}

export async function editarRepuesto(db: D1Database, b: Record<string, unknown>) {
  const e = planearEdicion(b);
  if (!(await db.prepare("SELECT 1 AS x FROM repuestos WHERE id = ?").bind(e.id).first())) throw new ErrorDePlan(404, "Ese repuesto no existe.");
  await correr(db, [db.prepare("UPDATE repuestos SET nombre = ?, nombre_clave = ?, obs = ?, updated_at = datetime('now') WHERE id = ?").bind(e.nombre, e.clave, e.obs, e.id)]);
  return e;
}
