import { ErrorDePlan } from "../../shared/taller/cubiertas-plan";
import { esFechaDeDia } from "../../shared/taller/cubiertas-db";
import {
  GARANTIA_POR_DEFECTO_MESES,
  MENSAJE_BATERIA_CAMBIO,
  cantidadDeBaterias,
  planearPoner,
  planearSalida,
  planearYaPuesta,
  validarCantidad,
  type BateriaParaPlanear,
  type IntencionDePoner,
  type IntencionDeSalida,
} from "../../shared/taller/baterias";
import { CANDADO_VACIO } from "./taller-cubiertas";

/**
 * Las baterías del Taller (migración 0069). Igual que las cubiertas y los equipos: toda escritura compuesta es UN solo `db.batch`
 * que arranca con un candado (`taller_candado`): si la batería que el usuario vio ya cambió de versión, el batch entero se deshace
 * con un 409.
 */

export interface BateriaModelo {
  id: number;
  marca: string;
  modelo: string;
  amperes: number;
  garantia_meses: number;
  activo: number;
}

export interface BateriaFila {
  id: number;
  modelo_id: number;
  codigo: string | null;
  fecha_compra: string | null;
  proveedor: string;
  precio_usd: number | null;
  estado: "stock" | "puesta" | "baja";
  obs: string;
  version: number;
}

export interface PuestaFila {
  id: number;
  bateria_id: number;
  truck_id: number;
  posicion: number;
  desde: string;
  hasta: string | null;
  donde: string;
  mecanico_id: number | null;
  mecanico_texto: string | null;
  driver_id: number | null;
  chofer_texto: string | null;
  destino_salida: "stock" | "baja" | null;
  motivo: string;
  /** Los nombres de la lista (si lo cargaron de la lista y no escrito), para no pedir los mecánicos y choferes aparte. */
  mecanico_nombre: string | null;
  chofer_nombre: string | null;
}

export interface VehiculoConBaterias {
  id: number;
  plate: string;
  clase: string | null;
  baterias_cantidad: number | null;
}

/** Todo lo que necesitan las pantallas, de una vez (son pocas filas): modelos, baterías, su historia y cuántas lleva cada vehículo. */
export async function listarBaterias(db: D1Database) {
  const [modelos, baterias, puestas, vehiculos] = await Promise.all([
    db.prepare("SELECT id, marca, modelo, amperes, garantia_meses, activo FROM bateria_modelos ORDER BY marca, modelo, amperes").all<BateriaModelo>(),
    db.prepare("SELECT id, modelo_id, codigo, fecha_compra, proveedor, precio_usd, estado, obs, version FROM baterias ORDER BY id").all<BateriaFila>(),
    db
      .prepare(
        `SELECT p.id, p.bateria_id, p.truck_id, p.posicion, p.desde, p.hasta, p.donde, p.mecanico_id, p.mecanico_texto, p.driver_id, p.chofer_texto,
                p.destino_salida, p.motivo, m.nombre AS mecanico_nombre, d.name AS chofer_nombre
           FROM bateria_puestas p
           LEFT JOIN mecanicos m ON m.id = p.mecanico_id
           LEFT JOIN drivers d ON d.id = p.driver_id
          ORDER BY p.desde, p.id`,
      )
      .all<PuestaFila>(),
    db.prepare("SELECT id, plate, clase, baterias_cantidad FROM trucks ORDER BY plate").all<VehiculoConBaterias>(),
  ]);
  return { modelos: modelos.results ?? [], baterias: baterias.results ?? [], puestas: puestas.results ?? [], vehiculos: vehiculos.results ?? [] };
}

const claveDelCodigo = (codigo: string): string => codigo.replace(/[\s-]+/g, "").toUpperCase();

function comoConflicto(e: unknown): ErrorDePlan | null {
  const texto = e instanceof Error ? `${e.message} ${(e as { cause?: { message?: string } }).cause?.message ?? ""}` : String(e);
  if (/uq_baterias_codigo|baterias\.codigo_clave/i.test(texto)) return new ErrorDePlan(409, "Ya hay una batería con ese código.");
  if (/uq_bateria_modelos|bateria_modelos\./i.test(texto)) return new ErrorDePlan(409, "Ya existe ese modelo de batería.");
  if (/CHECK constraint failed|UNIQUE constraint failed|uq_bateria_puesta/i.test(texto)) return new ErrorDePlan(409, MENSAJE_BATERIA_CAMBIO);
  return null;
}

async function correr(db: D1Database, sentencias: D1PreparedStatement[]): Promise<void> {
  try {
    await db.batch(sentencias);
  } catch (e) {
    throw comoConflicto(e) ?? e;
  }
}

const candadoDe = (db: D1Database, bateriaId: number, version: number) =>
  db.prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM baterias WHERE id = ? AND version = ?) THEN 1 ELSE 0 END").bind(bateriaId, version);

// ── Modelos ──

export interface DatosDeModelo {
  marca: string;
  modelo: string;
  amperes: number;
  garantia_meses: number;
}

export function validarModelo(b: Record<string, any>): DatosDeModelo {
  const marca = typeof b.marca === "string" ? b.marca.trim() : "";
  const modelo = typeof b.modelo === "string" ? b.modelo.trim() : "";
  if (!marca) throw new ErrorDePlan(400, "Falta la marca.");
  if (marca.length > 40 || modelo.length > 40) throw new ErrorDePlan(400, "La marca y el modelo no pueden pasar de 40 letras.");
  if (typeof b.amperes !== "number" || !Number.isInteger(b.amperes) || b.amperes < 1 || b.amperes > 2000) throw new ErrorDePlan(400, "Los amperes tienen que ser un número entero (por ejemplo 180).");
  const garantia = b.garantia_meses ?? GARANTIA_POR_DEFECTO_MESES;
  if (typeof garantia !== "number" || !Number.isInteger(garantia) || garantia < 1 || garantia > 120) throw new ErrorDePlan(400, "La garantía tiene que ser de 1 a 120 meses.");
  return { marca, modelo, amperes: b.amperes, garantia_meses: garantia };
}

export async function crearModelo(db: D1Database, d: DatosDeModelo): Promise<number> {
  try {
    const r = await db.prepare("INSERT INTO bateria_modelos (marca, modelo, amperes, garantia_meses) VALUES (?, ?, ?, ?)").bind(d.marca, d.modelo, d.amperes, d.garantia_meses).run();
    return r.meta.last_row_id as number;
  } catch (e) {
    throw comoConflicto(e) ?? e;
  }
}

// ── Altas ──

export interface DatosDeAlta {
  modelo_id: number;
  codigo: string | null;
  fecha_compra: string | null;
  proveedor: string;
  precio_usd: number | null;
  cantidad: number;
}

const MAX_ALTA = 50;

export function validarAlta(b: Record<string, any>, hoy: string, puedeElPrecio: boolean): DatosDeAlta {
  if (typeof b.modelo_id !== "number" || !Number.isInteger(b.modelo_id)) throw new ErrorDePlan(400, "Falta elegir el modelo de batería.");
  const cantidad = b.cantidad ?? 1;
  if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_ALTA) throw new ErrorDePlan(400, `La cantidad tiene que ser de 1 a ${MAX_ALTA}.`);
  const codigo = typeof b.codigo === "string" && b.codigo.trim() ? b.codigo.trim() : null;
  if (codigo && codigo.length > 40) throw new ErrorDePlan(400, "El código es demasiado largo.");
  if (codigo && cantidad > 1) throw new ErrorDePlan(400, "Un código es de una sola batería: cargalas de a una si tienen código.");
  const fecha = b.fecha_compra ?? null;
  if (fecha != null && (!esFechaDeDia(fecha) || fecha > hoy)) throw new ErrorDePlan(400, "La fecha de compra tiene que ser un día válido y no futuro.");
  const proveedor = typeof b.proveedor === "string" ? b.proveedor.trim() : "";
  if (proveedor.length > 80) throw new ErrorDePlan(400, "El proveedor es demasiado largo.");
  // El precio sólo lo carga quien puede verlo; al encargado se le ignora el que mande (igual que en las cubiertas).
  let precio: number | null = null;
  if (puedeElPrecio && b.precio_usd != null) {
    if (typeof b.precio_usd !== "number" || !Number.isFinite(b.precio_usd) || b.precio_usd < 0) throw new ErrorDePlan(400, "El precio tiene que ser un número de dólares.");
    precio = b.precio_usd;
  }
  return { modelo_id: b.modelo_id, codigo, fecha_compra: fecha, proveedor, precio_usd: precio, cantidad };
}

export async function darDeAlta(db: D1Database, d: DatosDeAlta, usuarioId: number | null): Promise<number> {
  const modelo = await db.prepare("SELECT activo FROM bateria_modelos WHERE id = ?").bind(d.modelo_id).first<{ activo: number }>();
  if (!modelo) throw new ErrorDePlan(404, "Ese modelo de batería no existe.");
  if (!modelo.activo) throw new ErrorDePlan(400, "Ese modelo de batería está dado de baja.");
  const una = () =>
    db
      .prepare("INSERT INTO baterias (modelo_id, codigo, codigo_clave, fecha_compra, proveedor, precio_usd, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(d.modelo_id, d.codigo, d.codigo ? claveDelCodigo(d.codigo) : null, d.fecha_compra, d.proveedor, d.precio_usd, usuarioId);
  await correr(db, Array.from({ length: d.cantidad }, una));
  return d.cantidad;
}

// ── Poner, sacar, dar de baja ──

async function bateriaParaPlanear(db: D1Database, id: unknown): Promise<BateriaParaPlanear | undefined> {
  if (typeof id !== "number") return undefined;
  return (await db.prepare("SELECT id, estado, version, fecha_compra FROM baterias WHERE id = ?").bind(id).first<BateriaParaPlanear>()) ?? undefined;
}

async function existe(db: D1Database, tabla: "mecanicos" | "drivers", id: number | null, mensaje: string): Promise<void> {
  if (id == null) return;
  if (!(await db.prepare(`SELECT 1 AS x FROM ${tabla} WHERE id = ?`).bind(id).first())) throw new ErrorDePlan(400, mensaje);
}

export async function ponerBateria(db: D1Database, i: IntencionDePoner, hoy: string, usuarioId: number | null) {
  const camion = await db.prepare("SELECT clase, baterias_cantidad FROM trucks WHERE id = ?").bind(i.truck_id).first<{ clase: string | null; baterias_cantidad: number | null }>();
  if (!camion) throw new ErrorDePlan(404, "El vehículo no existe.");
  const { results } = await db.prepare("SELECT posicion FROM bateria_puestas WHERE truck_id = ? AND hasta IS NULL").bind(i.truck_id).all<{ posicion: number }>();
  const plan = planearPoner(
    {
      bateria: await bateriaParaPlanear(db, i.bateria_id),
      cantidadDelVehiculo: cantidadDeBaterias(camion.clase, camion.baterias_cantidad),
      ocupadas: (results ?? []).map((r) => r.posicion),
      hoy,
    },
    i,
  );
  await existe(db, "mecanicos", plan.mecanico.id, "Ese mecánico no existe.");
  await existe(db, "drivers", plan.chofer.id, "Ese chofer no existe.");
  await correr(db, [
    candadoDe(db, plan.bateria_id, plan.version_vista),
    db
      .prepare(
        `INSERT INTO bateria_puestas (bateria_id, truck_id, posicion, desde, donde, mecanico_id, mecanico_texto, driver_id, chofer_texto, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(plan.bateria_id, plan.truck_id, plan.posicion, plan.desde, plan.donde, plan.mecanico.id, plan.mecanico.texto, plan.chofer.id, plan.chofer.texto, usuarioId),
    db.prepare("UPDATE baterias SET estado = 'puesta', version = version + 1, updated_at = datetime('now') WHERE id = ?").bind(plan.bateria_id),
    db.prepare(CANDADO_VACIO),
  ]);
  return plan;
}

export async function sacarBateria(db: D1Database, i: IntencionDeSalida, hoy: string) {
  const bateria = await bateriaParaPlanear(db, i.bateria_id);
  const abierta = bateria?.estado === "puesta" ? await db.prepare("SELECT id, desde FROM bateria_puestas WHERE bateria_id = ? AND hasta IS NULL").bind(bateria.id).first<{ id: number; desde: string }>() : null;
  const plan = planearSalida({ bateria, puestaAbierta: abierta ?? undefined, hoy }, i);
  const sentencias = [candadoDe(db, plan.bateria_id, plan.version_vista)];
  if (plan.cerrar) {
    sentencias.push(
      db.prepare("UPDATE bateria_puestas SET hasta = ?, destino_salida = ?, motivo = ? WHERE id = ? AND hasta IS NULL").bind(plan.cerrar.hasta, plan.destino, plan.motivo, plan.cerrar.puesta_id),
    );
  }
  // Una batería de stock que se da de baja no tiene período que cerrar: el motivo queda en su observación.
  sentencias.push(
    db
      .prepare("UPDATE baterias SET estado = ?, obs = CASE WHEN ? = 1 THEN ? ELSE obs END, version = version + 1, updated_at = datetime('now') WHERE id = ?")
      .bind(plan.destino, plan.cerrar ? 0 : 1, plan.motivo, plan.bateria_id),
    db.prepare(CANDADO_VACIO),
  );
  await correr(db, sentencias);
  return plan;
}

// ── Cargar una que ya está puesta ──

/**
 * UN solo `db.batch`: el modelo (si es nuevo), la batería (ya en estado «puesta») y su puesta abierta. Si la posición se ocupó entre
 * tanto, el índice único la rechaza y no queda nada (ni el modelo). Usa `last_insert_rowid()` entre sentencias del mismo batch.
 */
export async function cargarYaPuesta(db: D1Database, b: Record<string, any>, hoy: string, puedeElPrecio: boolean, usuarioId: number | null) {
  const nuevo = b.modelo_nuevo && typeof b.modelo_nuevo === "object" ? validarModelo(b.modelo_nuevo) : null;
  if (nuevo && b.modelo_id != null) throw new ErrorDePlan(400, "Elegí un modelo de la lista o cargá uno nuevo, no los dos.");
  if (!nuevo) {
    if (typeof b.modelo_id !== "number" || !Number.isInteger(b.modelo_id)) throw new ErrorDePlan(400, "Falta elegir el modelo de batería (o cargar uno nuevo).");
    const m = await db.prepare("SELECT activo FROM bateria_modelos WHERE id = ?").bind(b.modelo_id).first<{ activo: number }>();
    if (!m) throw new ErrorDePlan(404, "Ese modelo de batería no existe.");
    if (!m.activo) throw new ErrorDePlan(400, "Ese modelo de batería está dado de baja.");
  }
  const alta = validarAlta({ modelo_id: typeof b.modelo_id === "number" ? b.modelo_id : 0, codigo: b.codigo, fecha_compra: b.fecha_compra, proveedor: b.proveedor, precio_usd: b.precio_usd, cantidad: 1 }, hoy, puedeElPrecio);
  if (typeof b.truck_id !== "number" || !Number.isInteger(b.truck_id)) throw new ErrorDePlan(400, "Falta decir de qué vehículo.");
  const camion = await db.prepare("SELECT clase, baterias_cantidad FROM trucks WHERE id = ?").bind(b.truck_id).first<{ clase: string | null; baterias_cantidad: number | null }>();
  if (!camion) throw new ErrorDePlan(404, "El vehículo no existe.");
  const { results } = await db.prepare("SELECT posicion FROM bateria_puestas WHERE truck_id = ? AND hasta IS NULL").bind(b.truck_id).all<{ posicion: number }>();
  const plan = planearYaPuesta(
    { cantidadDelVehiculo: cantidadDeBaterias(camion.clase, camion.baterias_cantidad), ocupadas: (results ?? []).map((r) => r.posicion), hoy },
    { truck_id: b.truck_id, posicion: b.posicion, fecha: b.fecha, fecha_compra: alta.fecha_compra, donde: b.donde, mecanico_id: b.mecanico_id, mecanico_texto: b.mecanico_texto, driver_id: b.driver_id, chofer_texto: b.chofer_texto },
  );
  await existe(db, "mecanicos", plan.mecanico.id, "Ese mecánico no existe.");
  await existe(db, "drivers", plan.chofer.id, "Ese chofer no existe.");
  const sentencias: D1PreparedStatement[] = [];
  if (nuevo) sentencias.push(db.prepare("INSERT INTO bateria_modelos (marca, modelo, amperes, garantia_meses) VALUES (?, ?, ?, ?)").bind(nuevo.marca, nuevo.modelo, nuevo.amperes, nuevo.garantia_meses));
  sentencias.push(
    db
      .prepare(`INSERT INTO baterias (modelo_id, codigo, codigo_clave, fecha_compra, proveedor, precio_usd, estado, created_by) VALUES (${nuevo ? "last_insert_rowid()" : "?"}, ?, ?, ?, ?, ?, 'puesta', ?)`)
      .bind(...(nuevo ? [] : [alta.modelo_id]), alta.codigo, alta.codigo ? claveDelCodigo(alta.codigo) : null, alta.fecha_compra, alta.proveedor, alta.precio_usd, usuarioId),
    db
      .prepare(
        `INSERT INTO bateria_puestas (bateria_id, truck_id, posicion, desde, donde, mecanico_id, mecanico_texto, driver_id, chofer_texto, created_by)
         VALUES (last_insert_rowid(), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(plan.truck_id, plan.posicion, plan.desde, plan.donde, plan.mecanico.id, plan.mecanico.texto, plan.chofer.id, plan.chofer.texto, usuarioId),
    db.prepare(CANDADO_VACIO),
  );
  await correr(db, sentencias);
  return plan;
}

// ── Cuántas baterías lleva un vehículo ──

export async function cambiarCantidad(db: D1Database, truckId: unknown, cantidad: unknown): Promise<number> {
  if (typeof truckId !== "number" || !Number.isInteger(truckId)) throw new ErrorDePlan(400, "Falta decir de qué vehículo.");
  const n = validarCantidad(cantidad);
  if (!(await db.prepare("SELECT 1 AS x FROM trucks WHERE id = ?").bind(truckId).first())) throw new ErrorDePlan(404, "El vehículo no existe.");
  const arriba = await db.prepare("SELECT MAX(posicion) AS p FROM bateria_puestas WHERE truck_id = ? AND hasta IS NULL").bind(truckId).first<{ p: number | null }>();
  if (arriba?.p != null && arriba.p > n) throw new ErrorDePlan(409, `Hay una batería puesta en la posición ${arriba.p}: sacala antes de bajar la cantidad a ${n}.`);
  await db.prepare("UPDATE trucks SET baterias_cantidad = ? WHERE id = ?").bind(n, truckId).run();
  return n;
}
