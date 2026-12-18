import { ErrorDePlan, type Plan } from "../../shared/taller/cubiertas-plan";
import { CANDADO_VACIO, candado, comoConflicto as conflictoDeCubiertas, sentenciasDePlan } from "./taller-cubiertas";
import { nombresDeMecanicos, type ItemDeServiceDb, type MecanicoDeServiceDb, type ServiceDb } from "../../shared/taller/services-db";
import type { ClaseDeInsumo, Insumo, UnidadDeInsumo } from "../../shared/taller/insumos";
import type { ContextoDeService, ServicioPlaneado } from "../../shared/taller/services-plan";
import { costoDeService, type UsoConPrecio } from "../../shared/taller/costo-de-service";

/**
 * La base de los services, los insumos y los mecánicos del Taller (migración 0064). Igual que las cubiertas
 * (`taller-cubiertas.ts`): toda escritura compuesta es UN solo `db.batch` (una transacción en D1) y, cuando edita algo que el
 * usuario vio, arranca con un CANDADO (`taller_candado`) que lo deshace entero si ese algo ya cambió.
 */

export const MENSAJE_SERVICE_CAMBIO = "Otra persona cambió este service; recargá y probá de nuevo.";

/** Los errores de la base que quieren decir "otra persona se adelantó" (o un nombre repetido) y no "algo se rompió". */
function comoConflicto(e: unknown, siEsUnico: string): ErrorDePlan | null {
  const texto = e instanceof Error ? `${e.message} ${(e as { cause?: { message?: string } }).cause?.message ?? ""}` : String(e);
  if (/UNIQUE constraint failed/i.test(texto)) return new ErrorDePlan(409, siEsUnico);
  if (/CHECK constraint failed/i.test(texto)) return new ErrorDePlan(409, MENSAJE_SERVICE_CAMBIO);
  return null;
}

async function correr(db: D1Database, sentencias: D1PreparedStatement[], siEsUnico = MENSAJE_SERVICE_CAMBIO): Promise<D1Result[]> {
  try {
    return await db.batch(sentencias);
  } catch (e) {
    throw comoConflicto(e, siEsUnico) ?? e;
  }
}

// ── Mecánicos ──

export interface Mecanico {
  id: number;
  nombre: string;
  user_id: number | null;
  activo: number;
}

export async function listMecanicos(db: D1Database): Promise<Mecanico[]> {
  const { results } = await db.prepare("SELECT id, nombre, user_id, activo FROM mecanicos ORDER BY activo DESC, nombre COLLATE NOCASE").all<Mecanico>();
  return results ?? [];
}

export async function getMecanico(db: D1Database, id: number): Promise<Mecanico | null> {
  return (await db.prepare("SELECT id, nombre, user_id, activo FROM mecanicos WHERE id = ?").bind(id).first<Mecanico>()) ?? null;
}

const NOMBRE_REPETIDO = "Ya hay un mecánico con ese nombre.";

export async function crearMecanico(db: D1Database, nombre: string): Promise<number> {
  try {
    const r = await db.prepare("INSERT INTO mecanicos (nombre) VALUES (?)").bind(nombre).run();
    return r.meta.last_row_id as number;
  } catch (e) {
    throw comoConflicto(e, NOMBRE_REPETIDO) ?? e;
  }
}

export async function editarMecanico(db: D1Database, id: number, nombre: string, activo: boolean): Promise<void> {
  await correr(db, [db.prepare("UPDATE mecanicos SET nombre = ?, activo = ? WHERE id = ?").bind(nombre, activo ? 1 : 0, id)], NOMBRE_REPETIDO);
}

// ── Insumos ──

interface FilaDeInsumo extends Omit<Insumo, "activo" | "tipos_extra"> {
  activo: number;
  extras: string | null;
}

const SELECT_INSUMOS = `SELECT i.id, i.clase, i.tipo, i.marca, i.modelo, i.unidad, i.activo,
                               ROUND(COALESCE((SELECT SUM(m.cantidad) FROM insumo_movimientos m WHERE m.insumo_id = i.id), 0), 2) AS existencia,
                               i.precio_usd,
                               (SELECT GROUP_CONCAT(e.tipo) FROM insumo_tipos_extra e WHERE e.insumo_id = i.id) AS extras
                          FROM insumos i`;

const comoInsumo = ({ extras, ...f }: FilaDeInsumo): Insumo => ({ ...f, activo: f.activo === 1, tipos_extra: extras ? extras.split(",").sort() : [] });

/** Deja EXACTAMENTE esos otros tipos para el modelo (los que no estén se sacan). */
export async function guardarTiposExtra(db: D1Database, insumoId: number, tipos: string[]): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM insumo_tipos_extra WHERE insumo_id = ?").bind(insumoId),
    ...tipos.map((t) => db.prepare("INSERT INTO insumo_tipos_extra (insumo_id, tipo) VALUES (?, ?)").bind(insumoId, t)),
  ]);
}

/** Los insumos con lo que hay de cada uno (la suma de sus movimientos; puede ser negativa). */
export async function listInsumos(db: D1Database): Promise<Insumo[]> {
  const { results } = await db.prepare(`${SELECT_INSUMOS} ORDER BY i.activo DESC, i.clase, i.tipo, i.marca COLLATE NOCASE, i.modelo COLLATE NOCASE`).all<FilaDeInsumo>();
  return (results ?? []).map(comoInsumo);
}

export async function getInsumo(db: D1Database, id: number): Promise<Insumo | null> {
  const f = await db.prepare(`${SELECT_INSUMOS} WHERE i.id = ?`).bind(id).first<FilaDeInsumo>();
  return f ? comoInsumo(f) : null;
}

export interface DatosDeInsumo {
  clase: ClaseDeInsumo;
  tipo: string;
  marca: string;
  modelo: string;
  unidad: UnidadDeInsumo;
  /** El último precio en US$; `null` = sin precio. Sólo lo manda quien puede editar precios. */
  precio_usd?: number | null;
}

export async function crearInsumo(db: D1Database, d: DatosDeInsumo): Promise<number> {
  const r = await db
    .prepare("INSERT INTO insumos (clase, tipo, marca, modelo, unidad, precio_usd) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(d.clase, d.tipo, d.marca, d.modelo, d.unidad, d.precio_usd ?? null)
    .run();
  return r.meta.last_row_id as number;
}

/** `precio_usd` ausente (`undefined`) deja el precio como está; `null` lo borra. */
export async function editarInsumo(db: D1Database, id: number, d: { marca: string; modelo: string; activo: boolean; precio_usd?: number | null }): Promise<void> {
  if (d.precio_usd === undefined) {
    await db.prepare("UPDATE insumos SET marca = ?, modelo = ?, activo = ? WHERE id = ?").bind(d.marca, d.modelo, d.activo ? 1 : 0, id).run();
    return;
  }
  await db.prepare("UPDATE insumos SET marca = ?, modelo = ?, activo = ?, precio_usd = ? WHERE id = ?").bind(d.marca, d.modelo, d.activo ? 1 : 0, d.precio_usd, id).run();
}

export interface MovimientoDeInsumo {
  id: number;
  fecha: string;
  cantidad: number;
  obs: string;
  service_id: number | null;
  truck_id: number | null;
  /** El precio unitario de esa fila (la compra: lo pagado; el uso: el precio vigente al guardar). No lo ve el encargado. */
  precio_usd?: number | null;
}

export async function movimientosDeInsumo(db: D1Database, insumoId: number): Promise<MovimientoDeInsumo[]> {
  const { results } = await db
    .prepare("SELECT id, fecha, cantidad, obs, service_id, truck_id, precio_usd FROM insumo_movimientos WHERE insumo_id = ? ORDER BY fecha DESC, id DESC LIMIT 200")
    .bind(insumoId)
    .all<MovimientoDeInsumo>();
  return results ?? [];
}

/**
 * Una compra (+) o un ajuste (±) del stock. Los usos los escribe el service. Una compra con `precio_usd` guarda el precio en el
 * movimiento Y actualiza el último precio del modelo, en el mismo batch.
 */
export async function moverStock(
  db: D1Database,
  m: { insumo_id: number; fecha: string; cantidad: number; obs: string; precio_usd?: number | null },
  usuarioId: number | null,
): Promise<void> {
  const precio = m.precio_usd ?? null;
  const sentencias = [
    db
      .prepare("INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad, obs, precio_usd, created_by) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(m.insumo_id, m.fecha, m.cantidad, m.obs, precio, usuarioId),
    ...(precio == null ? [] : [db.prepare("UPDATE insumos SET precio_usd = ? WHERE id = ?").bind(precio, m.insumo_id)]),
  ];
  await db.batch(sentencias);
}

/**
 * «Pasar a otro modelo»: resta en el modelo equivocado y suma en el correcto, en UN solo batch (o pasan los dos movimientos o
 * ninguno). Son dos ajustes, sin precio: el costo del stock no se toca (el costo de un service sale sólo de sus salidas).
 */
export async function pasarStock(
  db: D1Database,
  p: { desde: number; hacia: number; fecha: string; cantidad: number; obsSale: string; obsEntra: string },
  usuarioId: number | null,
): Promise<void> {
  const sql = "INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad, obs, precio_usd, created_by) VALUES (?, ?, ?, ?, NULL, ?)";
  await db.batch([
    db.prepare(sql).bind(p.desde, p.fecha, -p.cantidad, p.obsSale, usuarioId),
    db.prepare(sql).bind(p.hacia, p.fecha, p.cantidad, p.obsEntra, usuarioId),
  ]);
}

// ── Qué insumo usa cada camión ──

export interface AsignacionDeCamion {
  truck_id: number;
  tipo: string;
  insumo_id: number;
}

export async function listAsignaciones(db: D1Database, truckId?: number): Promise<AsignacionDeCamion[]> {
  const q = truckId == null ? db.prepare("SELECT truck_id, tipo, insumo_id FROM camion_insumos ORDER BY truck_id, tipo") : db.prepare("SELECT truck_id, tipo, insumo_id FROM camion_insumos WHERE truck_id = ? ORDER BY tipo").bind(truckId);
  const { results } = await q.all<AsignacionDeCamion>();
  return results ?? [];
}

/** Cambia lo que usa un camión: `insumo_id` null deja ese tipo sin asignar. Todo o nada. */
export async function guardarAsignaciones(db: D1Database, truckId: number, cambios: { tipo: string; insumo_id: number | null }[]): Promise<void> {
  if (cambios.length === 0) return; // db.batch([]) no es un batch válido: sin cambios no hay nada que guardar
  await correr(
    db,
    cambios.map((c) =>
      c.insumo_id == null
        ? db.prepare("DELETE FROM camion_insumos WHERE truck_id = ? AND tipo = ?").bind(truckId, c.tipo)
        : db
            .prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, ?, ?) ON CONFLICT (truck_id, tipo) DO UPDATE SET insumo_id = excluded.insumo_id")
            .bind(truckId, c.tipo, c.insumo_id),
    ),
  );
}

/**
 * Deja las matrículas que usan un modelo EXACTAMENTE como la lista: las que se agregan se asignan (si tenían otro modelo de ese
 * tipo, se reemplaza) y las que ya no están quedan sin asignar para ese tipo. Todo en un solo batch. Devuelve las que cambiaron de
 * modelo, con el que usaban antes.
 */
export async function asignarCamionesAlInsumo(
  db: D1Database,
  insumoId: number,
  tipo: string,
  truckIds: number[],
): Promise<{ truck_id: number; antes: number }[]> {
  const actuales = (await listAsignaciones(db)).filter((a) => a.tipo === tipo);
  const queda = new Set(truckIds);
  const cambiaron = actuales.filter((a) => queda.has(a.truck_id) && a.insumo_id !== insumoId).map((a) => ({ truck_id: a.truck_id, antes: a.insumo_id }));
  const sacar = actuales.filter((a) => a.insumo_id === insumoId && !queda.has(a.truck_id));
  const sentencias = [
    ...sacar.map((a) => db.prepare("DELETE FROM camion_insumos WHERE truck_id = ? AND tipo = ?").bind(a.truck_id, tipo)),
    ...truckIds.map((t) =>
      db
        .prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, ?, ?) ON CONFLICT (truck_id, tipo) DO UPDATE SET insumo_id = excluded.insumo_id")
        .bind(t, tipo, insumoId),
    ),
  ];
  if (sentencias.length > 0) await correr(db, sentencias);
  return cambiaron;
}

// ── Services ──

export type { ItemDeServiceDb, ServiceDb };

const SELECT_SERVICES = `SELECT s.id, s.truck_id, s.fecha, s.km, s.tipos, s.mecanico_id, s.mecanico_texto,
                                COALESCE(m.nombre, s.mecanico_texto, '') AS mecanico,
                                s.driver_id, s.chofer_texto, COALESCE(d.name, s.chofer_texto, '') AS chofer,
                                s.obs, s.es_carga_inicial, s.version, s.created_at
                           FROM taller_services s
                           LEFT JOIN mecanicos m ON m.id = s.mecanico_id
                           LEFT JOIN drivers d ON d.id = s.driver_id`;

const ORDEN = "ORDER BY s.fecha DESC, s.km DESC, s.id DESC";

type FilaDeService = Omit<ServiceDb, "items" | "mecanicos">;

/** Los mecánicos de cada service: los de la 0068 o, en un service de antes, el de las columnas viejas (una lista de uno). */
async function mecanicosDe(db: D1Database, filas: FilaDeService[], donde: { sql: string; valores: unknown[] }): Promise<Map<number, MecanicoDeServiceDb[]>> {
  const { results } = await db
    .prepare(
      `SELECT sm.service_id, sm.mecanico_id, sm.texto, COALESCE(m.nombre, sm.texto, '') AS nombre
         FROM taller_service_mecanicos sm LEFT JOIN mecanicos m ON m.id = sm.mecanico_id
        WHERE sm.service_id IN (SELECT s.id FROM taller_services s ${donde.sql}) ORDER BY sm.service_id, sm.orden`,
    )
    .bind(...donde.valores)
    .all<MecanicoDeServiceDb & { service_id: number }>();
  const porService = new Map<number, MecanicoDeServiceDb[]>();
  for (const { service_id, ...m } of results ?? []) porService.set(service_id, [...(porService.get(service_id) ?? []), m]);
  for (const f of filas) {
    if (!porService.has(f.id) && f.mecanico) porService.set(f.id, [{ mecanico_id: f.mecanico_id, texto: f.mecanico_texto, nombre: f.mecanico }]);
  }
  return porService;
}

/** Las salidas de stock de esos services con el precio que quedó guardado en cada una. */
async function usosConPrecio(db: D1Database, donde: { sql: string; valores: unknown[] }): Promise<UsoConPrecio[]> {
  const { results } = await db
    .prepare(
      `SELECT m.service_id, m.insumo_id, -m.cantidad AS cantidad, m.precio_usd, i.tipo
         FROM insumo_movimientos m JOIN insumos i ON i.id = m.insumo_id
        WHERE m.cantidad < 0 AND m.service_id IN (SELECT s.id FROM taller_services s ${donde.sql}) ORDER BY m.id`,
    )
    .bind(...donde.valores)
    .all<UsoConPrecio>();
  return results ?? [];
}

async function conItems(db: D1Database, filas: FilaDeService[], donde: { sql: string; valores: unknown[] }): Promise<ServiceDb[]> {
  if (filas.length === 0) return [];
  const mecanicos = await mecanicosDe(db, filas, donde);
  const usosPorService = new Map<number, UsoConPrecio[]>();
  for (const u of await usosConPrecio(db, donde)) usosPorService.set(u.service_id, [...(usosPorService.get(u.service_id) ?? []), u]);
  const { results } = await db
    .prepare(`SELECT id, service_id, seccion, sujeto, pieza, accion, posicion, medida, obs, insumo_id, cantidad, fuera_del_tipo
                FROM taller_service_items WHERE service_id IN (SELECT s.id FROM taller_services s ${donde.sql}) ORDER BY id`)
    .bind(...donde.valores)
    .all<ItemDeServiceDb & { service_id: number }>();
  const porService = new Map<number, ItemDeServiceDb[]>();
  for (const { service_id, ...item } of results ?? []) porService.set(service_id, [...(porService.get(service_id) ?? []), item]);
  return filas.map((s) => {
    const quienes = mecanicos.get(s.id) ?? [];
    return { ...s, mecanico: nombresDeMecanicos(quienes.map((m) => m.nombre)), mecanicos: quienes, items: porService.get(s.id) ?? [], costo: costoDeService(usosPorService.get(s.id) ?? []) };
  });
}

/** Los services, el más reciente primero, de un camión o de todos. Cada uno con sus ítems. */
export async function listServices(db: D1Database, truckId?: number): Promise<ServiceDb[]> {
  const donde = truckId == null ? { sql: "", valores: [] } : { sql: "WHERE s.truck_id = ?", valores: [truckId] };
  const filas = await db.prepare(`${SELECT_SERVICES} ${truckId == null ? "" : "WHERE s.truck_id = ?"} ${ORDEN}`).bind(...donde.valores).all<FilaDeService>();
  return conItems(db, filas.results ?? [], donde);
}

export async function getService(db: D1Database, id: number): Promise<ServiceDb | null> {
  const fila = await db.prepare(`${SELECT_SERVICES} WHERE s.id = ?`).bind(id).first<FilaDeService>();
  if (!fila) return null;
  return (await conItems(db, [fila], { sql: "WHERE s.id = ?", valores: [id] }))[0];
}

/** Lo que la base sabe y hace falta para validar un service de ese camión (ver `planearService`). */
export async function contextoDeService(
  db: D1Database,
  truckId: number | null,
  salvoServiceId: number | null,
  hoy: string,
): Promise<ContextoDeService> {
  const camion = truckId == null ? null : await db.prepare("SELECT id, odometer_km FROM trucks WHERE id = ?").bind(truckId).first<{ id: number; odometer_km: number | null }>();
  const [insumos, repuestos, mecanicos, choferes, ultimo] = await Promise.all([
    db.prepare("SELECT id, clase, unidad FROM insumos").all<{ id: number; clase: ClaseDeInsumo; unidad: UnidadDeInsumo }>(),
    db
      .prepare("SELECT r.id, r.nombre, COALESCE(SUM(m.cantidad), 0) AS existencia FROM repuestos r LEFT JOIN repuesto_movimientos m ON m.repuesto_id = r.id GROUP BY r.id")
      .all<{ id: number; nombre: string; existencia: number }>(),
    db.prepare("SELECT id FROM mecanicos").all<{ id: number }>(),
    db.prepare("SELECT id FROM drivers").all<{ id: number }>(),
    truckId == null
      ? Promise.resolve(null)
      : db
          .prepare("SELECT fecha, km FROM taller_services WHERE truck_id = ? AND id != ? AND tipos <> '' AND ',' || tipos || ',' NOT LIKE '%,CT,%' ORDER BY fecha DESC, km DESC LIMIT 1")
          .bind(truckId, salvoServiceId ?? 0)
          .first<{ fecha: string; km: number }>(),
  ]);
  return {
    camion: camion ? { id: camion.id, odometro: camion.odometer_km } : undefined,
    insumos: new Map((insumos.results ?? []).map((i) => [i.id, i])),
    repuestos: new Map((repuestos.results ?? []).map((r) => [r.id, r])),
    mecanicos: new Set((mecanicos.results ?? []).map((m) => m.id)),
    choferes: new Set((choferes.results ?? []).map((d) => d.id)),
    ultimo: ultimo ?? undefined,
    hoy,
  };
}

// 100 parámetros como mucho por sentencia en D1: 10 ítems × 10 = 100 no entra, por eso de a 8.
const ITEMS_POR_SENTENCIA = 8;
const USOS_POR_SENTENCIA = 10;

/** El id del service: el número si ya existe, o el recién insertado en este mismo batch (el mayor, que es el de la sentencia anterior). */
const idSql = (id: number | null) => (id == null ? "(SELECT MAX(id) FROM taller_services)" : String(Math.trunc(id)));

/**
 * `preciosViejos`: al EDITAR un service, el precio con el que ya habían quedado sus usos (insumo → precio, puede ser `null`): se
 * conserva, así editar la cantidad no vuelve a valuar el service a precios de hoy. Un insumo que no estaba se valúa al precio vigente.
 */
function sentenciasDeHijos(
  db: D1Database,
  plan: ServicioPlaneado,
  id: number | null,
  usuarioId: number | null,
  conRepuestos = false,
  preciosViejos?: ReadonlyMap<number, number | null>,
): D1PreparedStatement[] {
  const sentencias: D1PreparedStatement[] = [];
  if (plan.mecanicos.length > 0) {
    sentencias.push(
      db
        .prepare(`INSERT INTO taller_service_mecanicos (service_id, orden, mecanico_id, texto) VALUES ${plan.mecanicos.map(() => `(${idSql(id)}, ?, ?, ?)`).join(", ")}`)
        .bind(...plan.mecanicos.flatMap((m, orden) => [orden, m.mecanico_id, m.texto])),
    );
  }
  for (let i = 0; i < plan.items.length; i += ITEMS_POR_SENTENCIA) {
    const tanda = plan.items.slice(i, i + ITEMS_POR_SENTENCIA);
    sentencias.push(
      db
        .prepare(
          `INSERT INTO taller_service_items (service_id, seccion, sujeto, pieza, accion, posicion, medida, obs, insumo_id, cantidad, fuera_del_tipo)
           VALUES ${tanda.map(() => `(${idSql(id)}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).join(", ")}`,
        )
        .bind(...tanda.flatMap((t) => [t.seccion, t.sujeto, t.pieza, t.accion, t.posicion, t.medida, t.obs, t.insumo_id, t.cantidad, t.fuera_del_tipo])),
    );
  }
  for (let i = 0; i < plan.usos.length; i += USOS_POR_SENTENCIA) {
    const tanda = plan.usos.slice(i, i + USOS_POR_SENTENCIA);
    sentencias.push(
      db
        .prepare(
          // El precio unitario se copia ACÁ, en la misma sentencia (INSERT … SELECT del último precio): nadie puede cambiarlo entre medio.
          `INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad, obs, service_id, truck_id, created_by, precio_usd)
           VALUES ${tanda.map((u) => `(?, ?, ?, ?, ${idSql(id)}, ?, ?, ${preciosViejos?.has(u.insumo_id) ? "?" : `(SELECT precio_usd FROM insumos WHERE id = ${Math.trunc(u.insumo_id)})`})`).join(", ")}`,
        )
        .bind(...tanda.flatMap((u) => [u.insumo_id, u.fecha, u.cantidad, u.obs, u.truck_id, usuarioId, ...(preciosViejos?.has(u.insumo_id) ? [preciosViejos.get(u.insumo_id) ?? null] : [])])),
    );
  }
  // Lo que sale de Repuestos, ligado al service (service_id) para poder devolverlo si el service se borra.
  if (conRepuestos) {
    for (const r of plan.repuestos) {
      sentencias.push(
        db
          .prepare("INSERT INTO repuesto_movimientos (repuesto_id, fecha, cantidad, truck_id, obs, service_id, created_by) VALUES (?, ?, ?, ?, ?, " + idSql(id) + ", ?)")
          .bind(r.repuesto_id, r.fecha, r.cantidad, r.truck_id, r.obs, usuarioId),
      );
    }
  }
  return sentencias;
}

export const MENSAJE_REPUESTO_AGOTADO = "Se acabó el stock de un repuesto mientras cargabas la reparación; recargá y probá de nuevo. No se guardó nada.";

/**
 * Un candado por repuesto, al principio del batch: comprueba EN LA BASE que lo que el service saca todavía alcanza (aunque otra persona
 * haya sacado entre tanto). Si no, el CHECK de `taller_candado` falla y se deshace el batch entero: ni el service ni nada.
 */
function candadosDeRepuestos(db: D1Database, plan: ServicioPlaneado): D1PreparedStatement[] {
  const total = new Map<number, number>();
  for (const r of plan.repuestos) total.set(r.repuesto_id, (total.get(r.repuesto_id) ?? 0) + r.cantidad);
  return [...total].map(([id, n]) =>
    db
      .prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN (SELECT COALESCE(SUM(cantidad), 0) FROM repuesto_movimientos WHERE repuesto_id = ?) + ? >= 0 THEN 1 ELSE 0 END")
      .bind(id, n),
  );
}

/** Crea un service, sus ítems y lo que sale del stock, en un solo batch. Devuelve su id. */
export async function crearService(db: D1Database, plan: ServicioPlaneado, usuarioId: number | null): Promise<number> {
  const f = plan.fila;
  const guardas = candadosDeRepuestos(db, plan);
  const sentencias = [
    ...guardas,
    db
      .prepare(
        `INSERT INTO taller_services (truck_id, fecha, km, tipos, mecanico_id, mecanico_texto, driver_id, chofer_texto, obs, es_carga_inicial, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(f.truck_id, f.fecha, f.km, f.tipos, f.mecanico_id, f.mecanico_texto, f.driver_id, f.chofer_texto, f.obs, f.es_carga_inicial, usuarioId),
    ...sentenciasDeHijos(db, plan, null, usuarioId, true),
    ...(guardas.length > 0 ? [db.prepare(CANDADO_VACIO)] : []),
  ];
  try {
    const resultados = await db.batch(sentencias);
    // Después de los candados (si hay) viene el INSERT del service: su `last_row_id` es el id.
    return resultados[guardas.length].meta.last_row_id as number;
  } catch (e) {
    if (guardas.length > 0 && /CHECK constraint failed/i.test(textoDeError(e))) throw new ErrorDePlan(409, MENSAJE_REPUESTO_AGOTADO);
    throw comoConflicto(e, MENSAJE_SERVICE_CAMBIO) ?? e;
  }
}

const textoDeError = (e: unknown) => (e instanceof Error ? `${e.message} ${(e as { cause?: { message?: string } }).cause?.message ?? ""}` : String(e));

/**
 * Crea un service que además mueve cubiertas (SCAL-75): el service, sus ítems, lo que sale del stock y TODOS los movimientos de
 * cubiertas, en un solo batch. Arranca con el candado de las cubiertas: si alguna cambió desde que se abrió el formulario, el batch
 * entero se deshace y no queda nada (ni el service). Los tramos y balanceos quedan ligados al service (0065).
 */
export async function crearServiceConCubiertas(db: D1Database, plan: ServicioPlaneado, cubiertas: Plan, usuarioId: number | null): Promise<number> {
  const f = plan.fila;
  const guarda = candado(db, cubiertas);
  const guardasRepuestos = candadosDeRepuestos(db, plan);
  const nGuardas = (guarda ? 1 : 0) + guardasRepuestos.length;
  const sentencias: D1PreparedStatement[] = [
    ...(guarda ? [guarda] : []),
    ...guardasRepuestos,
    db
      .prepare(
        `INSERT INTO taller_services (truck_id, fecha, km, tipos, mecanico_id, mecanico_texto, driver_id, chofer_texto, obs, es_carga_inicial, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(f.truck_id, f.fecha, f.km, f.tipos, f.mecanico_id, f.mecanico_texto, f.driver_id, f.chofer_texto, f.obs, f.es_carga_inicial, usuarioId),
    ...sentenciasDeHijos(db, plan, null, usuarioId, true),
    ...sentenciasDePlan(db, cubiertas, usuarioId, idSql(null)),
  ];
  if (nGuardas > 0) sentencias.push(db.prepare(CANDADO_VACIO));
  try {
    const resultados = await db.batch(sentencias);
    return resultados[nGuardas].meta.last_row_id as number;
  } catch (e) {
    if (guardasRepuestos.length > 0 && !guarda && /CHECK constraint failed/i.test(textoDeError(e))) throw new ErrorDePlan(409, MENSAJE_REPUESTO_AGOTADO);
    throw conflictoDeCubiertas(e) ?? e;
  }
}

/** ¿Este service movió cubiertas (rotó, cambió, sacó, dio de baja o balanceó)? Si sí, no se borra ni se le tocan los ítems de cubiertas. */
export async function movioCubiertas(db: D1Database, id: number): Promise<boolean> {
  const r = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM cubierta_tramos WHERE service_abre_id = ?1 OR service_cierra_id = ?1)
           OR EXISTS (SELECT 1 FROM cubierta_balanceos WHERE service_id = ?1) AS si`,
    )
    .bind(id)
    .first<{ si: number }>();
  return r?.si === 1;
}

const CANDADO_DE_SERVICE = "INSERT INTO taller_candado (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM taller_services WHERE id = ? AND version = ?) THEN 1 ELSE 0 END";

/**
 * Cambia un service que el usuario vio en la versión `version`: se reemplazan sus datos, sus ítems y sus usos de stock (los
 * viejos se devuelven al stock y se anotan los nuevos). Si otra persona lo cambió o lo borró mientras tanto, 409.
 */
export async function editarService(db: D1Database, id: number, version: number, plan: ServicioPlaneado, usuarioId: number | null, conservarCubiertas = false): Promise<void> {
  const f = plan.fila;
  // El precio con el que ya habían quedado los usos de este service. Si otra persona lo cambia entre esta lectura y el batch, el candado de versión lo frena.
  const { results: viejos } = await db.prepare("SELECT insumo_id, precio_usd FROM insumo_movimientos WHERE service_id = ? AND cantidad < 0 ORDER BY id").bind(id).all<{ insumo_id: number; precio_usd: number | null }>();
  const preciosViejos = new Map<number, number | null>();
  for (const v of viejos ?? []) if (!preciosViejos.has(v.insumo_id) || preciosViejos.get(v.insumo_id) == null) preciosViejos.set(v.insumo_id, v.precio_usd);
  await correr(db, [
    db.prepare(CANDADO_DE_SERVICE).bind(id, version),
    db
      .prepare(
        `UPDATE taller_services SET truck_id = ?, fecha = ?, km = ?, tipos = ?, mecanico_id = ?, mecanico_texto = ?, driver_id = ?, chofer_texto = ?,
                obs = ?, es_carga_inicial = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`,
      )
      .bind(f.truck_id, f.fecha, f.km, f.tipos, f.mecanico_id, f.mecanico_texto, f.driver_id, f.chofer_texto, f.obs, f.es_carga_inicial, id),
    // Las salidas de repuestos de este service siguen al service: si se corrigió el camión o la fecha, la historia de Repuestos no puede quedar con los viejos.
    db.prepare("UPDATE repuesto_movimientos SET truck_id = ?, fecha = ? WHERE service_id = ?").bind(f.truck_id, f.fecha, id),
    // Si el service movió cubiertas, sus ítems de cubiertas son el registro de lo que pasó: no se tocan.
    db.prepare(conservarCubiertas ? "DELETE FROM taller_service_items WHERE service_id = ? AND seccion <> 'Cubiertas'" : "DELETE FROM taller_service_items WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM insumo_movimientos WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM taller_service_mecanicos WHERE service_id = ?").bind(id),
    ...sentenciasDeHijos(db, plan, id, usuarioId, false, preciosViejos),
  ]);
}

/** Borra un service y devuelve al stock lo que había gastado (sus usos se borran), todo en un batch. */
export async function borrarService(db: D1Database, id: number, version: number): Promise<void> {
  await correr(db, [
    db.prepare(CANDADO_DE_SERVICE).bind(id, version),
    db.prepare("DELETE FROM insumo_movimientos WHERE service_id = ?").bind(id),
    // Los repuestos que sacó la reparación vuelven al stock.
    db.prepare("DELETE FROM repuesto_movimientos WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM taller_service_items WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM taller_service_mecanicos WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM taller_services WHERE id = ?").bind(id),
  ]);
}

/** El intervalo de service propio de un camión (km); `null` vuelve al de su tipo de vehículo. */
export async function setIntervaloDeService(db: D1Database, truckId: number, km: number | null): Promise<void> {
  await db.prepare("UPDATE trucks SET intervalo_service_km = ? WHERE id = ?").bind(km, truckId).run();
}
