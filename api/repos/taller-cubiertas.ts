import { codigoCoincideConLaBusqueda } from "../../shared/taller/codigo-cubierta";
import {
  claveDelCodigo,
  conRecorrido,
  type CubiertaConRecorrido,
  type FilaDeBalanceo,
  type FilaDeCubierta,
  type FilaDeTramo,
} from "../../shared/taller/cubiertas-db";
import type { DeshacerCarga, ResultadoDeCorreccion } from "../../shared/taller/correcciones";
import {
  ErrorDePlan,
  MENSAJE_DE_CONCURRENCIA,
  estadoDesdeFilas,
  type CamionParaPlanear,
  type CubiertaDeCompra,
  type EstadoParaPlanear,
  type Plan,
} from "../../shared/taller/cubiertas-plan";
import { disposicionDeCamion } from "../../shared/taller/flota-real";
import { posiciones, type ClaseDeEje } from "../../shared/taller/disposicion";
import type { Truck } from "../../shared/domain";
import { conKmDeEquipo, listarEnganches } from "./enganches";
import type { Enganche } from "../../shared/taller/equipos";

/**
 * La base de las cubiertas del Taller (migración 0062). Toda escritura compuesta es UN solo `db.batch`: D1 lo ejecuta como una
 * transacción. El batch arranca con un CANDADO (`taller_candado`): un INSERT que da error —y por lo tanto deshace todo— si
 * algo de lo que el usuario vio cambió mientras tanto (la versión de una cubierta, una posición que estaba vacía).
 */

export interface Modelo {
  id: number;
  nombre: string;
  medida: string;
  activo: number;
  /** El último precio de compra del modelo (US$), de referencia. `null`: sin precio. */
  precio_usd: number | null;
}

export async function listModelos(db: D1Database): Promise<Modelo[]> {
  const { results } = await db.prepare("SELECT id, nombre, medida, activo, precio_usd FROM cubierta_modelos ORDER BY activo DESC, nombre").all<Modelo>();
  return results ?? [];
}

export async function getModelo(db: D1Database, id: number): Promise<Modelo | null> {
  return (await db.prepare("SELECT id, nombre, medida, activo, precio_usd FROM cubierta_modelos WHERE id = ?").bind(id).first<Modelo>()) ?? null;
}

export async function crearModelo(db: D1Database, nombre: string, medida: string, precioUsd: number | null = null): Promise<number> {
  const r = await db.prepare("INSERT INTO cubierta_modelos (nombre, medida, precio_usd) VALUES (?, ?, ?)").bind(nombre, medida, precioUsd).run();
  return r.meta.last_row_id as number;
}

export async function editarModelo(db: D1Database, id: number, nombre: string, medida: string, activo: boolean, precioUsd: number | null): Promise<void> {
  await db.prepare("UPDATE cubierta_modelos SET nombre = ?, medida = ?, activo = ?, precio_usd = ? WHERE id = ?").bind(nombre, medida, activo ? 1 : 0, precioUsd, id).run();
}

// ── Lectura ──

type FilaDeCamion = Pick<Truck, "id" | "plate" | "type" | "clase" | "odometer_km" | "disposicion_taller">;

async function camiones(db: D1Database): Promise<FilaDeCamion[]> {
  const { results } = await db.prepare("SELECT id, plate, type, clase, odometer_km, disposicion_taller FROM trucks").all<FilaDeCamion>();
  return results ?? [];
}

/** Cuántas posiciones de cubierta tiene un vehículo, según la disposición que se le eligió (o la deducida del texto). */
export function cantidadDePosiciones(t: Pick<Truck, "type" | "clase"> & { disposicion_taller?: string | null }): number {
  if (t.clase === "montacargas") return 0;
  return posiciones(disposicionDeCamion(t)).length;
}

const paraPlanear = (t: FilaDeCamion): CamionParaPlanear => ({
  id: t.id,
  patente: t.plate,
  odometro: t.odometer_km ?? 0,
  posiciones: cantidadDePosiciones(t),
});

async function todasLasFilas(db: D1Database): Promise<{ cubiertas: FilaDeCubierta[]; tramos: FilaDeTramo[]; balanceos: FilaDeBalanceo[] }> {
  const [c, t, b] = await db.batch([
    db.prepare("SELECT * FROM cubiertas ORDER BY id"),
    db.prepare("SELECT * FROM cubierta_tramos ORDER BY id"),
    db.prepare("SELECT * FROM cubierta_balanceos ORDER BY id"),
  ]);
  return {
    cubiertas: (c.results ?? []) as unknown as FilaDeCubierta[],
    tramos: (t.results ?? []) as unknown as FilaDeTramo[],
    balanceos: (b.results ?? []) as unknown as FilaDeBalanceo[],
  };
}

export interface FiltroDeCubiertas {
  /** `stock` (nuevas y usadas), `en_uso` o `baja`. Sin nada: todas. */
  grupo?: "stock" | "en_uso" | "baja";
  truck_id?: number;
  id?: number;
  /** Lo que se buscó: se compara con el código por clave ("tsm1" encuentra "TSM 01"). */
  q?: string;
}

/** Las cubiertas con su recorrido, sus km y su color. */
export async function listarCubiertas(db: D1Database, filtro: FiltroDeCubiertas = {}): Promise<CubiertaConRecorrido[]> {
  const [filas, flotaCruda, enganches, aRevisar] = await Promise.all([todasLasFilas(db), camiones(db), listarEnganches(db), tramosARevisar(db)]);
  const flota = conKmDeEquipo(flotaCruda, enganches);
  const odometros = new Map(flota.map((t) => [t.id, t.odometer_km ?? 0]));
  const queda = (c: FilaDeCubierta) =>
    (filtro.id == null || c.id === filtro.id) &&
    (filtro.truck_id == null || c.truck_id === filtro.truck_id) &&
    (filtro.q == null || codigoCoincideConLaBusqueda(c.codigo, filtro.q)) &&
    (filtro.grupo == null ||
      (filtro.grupo === "stock" ? c.estado === "stock_nueva" || c.estado === "stock_usada" : c.estado === filtro.grupo));
  const clases = new Map(flota.map((t) => [t.id, posiciones(disposicionDeCamion(t))]));
  const claseDe = (truckId: number, posicion: number): ClaseDeEje => clases.get(truckId)?.find((p) => p.numero === posicion)?.clase ?? "resto";
  return filas.cubiertas.filter(queda).map((c) => {
    const una = conRecorrido(c, filas.tramos, filas.balanceos, (id) => odometros.get(id), claseDe);
    const marcado = una.tramos.map((t) => aRevisar.get(t.id)).find((x) => x != null);
    return marcado ? { ...una, revisar_km: marcado } : una;
  });
}

/** Los tramos que el script de la carga inicial de equipos dejó para revisar (tabla `tramos_a_revisar`), por id de tramo. */
async function tramosARevisar(db: D1Database): Promise<Map<number, { tramo_id: number; km_sugerido: number | null; motivo: string }>> {
  const { results } = await db.prepare("SELECT tramo_id, km_sugerido, motivo FROM tramos_a_revisar").all<{ tramo_id: number; km_sugerido: number | null; motivo: string }>();
  return new Map((results ?? []).map((r) => [r.tramo_id, r]));
}

/** Lo que el planificador necesita saber: todas las cubiertas y los camiones con su odómetro. */
export async function estadoParaPlanear(db: D1Database): Promise<{ estado: EstadoParaPlanear; camiones: Map<number, FilaDeCamion>; enganches: Enganche[] }> {
  const [filas, flotaCruda, enganches] = await Promise.all([todasLasFilas(db), camiones(db), listarEnganches(db)]);
  // El "odómetro de hoy" de un remolque es su contador de equipo (el del tractor que lo lleva), no su `odometer_km`.
  const flota = conKmDeEquipo(flotaCruda, enganches);
  return { estado: estadoDesdeFilas(filas.cubiertas, flota.map(paraPlanear)), camiones: new Map(flota.map((t) => [t.id, t])), enganches };
}

// ── Escritura ──

/** Los errores de la base que quieren decir "otra persona se adelantó" y no "algo se rompió". */
export function comoConflicto(e: unknown): ErrorDePlan | null {
  const texto = e instanceof Error ? `${e.message} ${(e as { cause?: { message?: string } }).cause?.message ?? ""}` : String(e);
  if (/idx_cubiertas_codigo|cubiertas\.codigo/i.test(texto)) return new ErrorDePlan(409, "Ya hay una cubierta con ese código.");
  if (/CHECK constraint failed|UNIQUE constraint failed|idx_cubiertas_posicion|idx_cubierta_tramos_abierto/i.test(texto)) {
    return new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
  }
  return null;
}

async function correr(db: D1Database, sentencias: D1PreparedStatement[]): Promise<void> {
  try {
    await db.batch(sentencias);
  } catch (e) {
    throw comoConflicto(e) ?? e;
  }
}

export const CANDADO_VACIO = "DELETE FROM taller_candado";

/** La primera sentencia del batch: si lo que el usuario vio ya no está igual, da error y el batch entero se deshace. */
export function candado(db: D1Database, plan: Pick<Plan, "cambios" | "vacias">): D1PreparedStatement | null {
  const condiciones: string[] = [];
  const valores: unknown[] = [];
  for (const c of plan.cambios) {
    if (c.id == null) continue;
    condiciones.push("EXISTS (SELECT 1 FROM cubiertas WHERE id = ? AND version = ?)");
    valores.push(c.id, c.version);
  }
  for (const v of plan.vacias) {
    condiciones.push("NOT EXISTS (SELECT 1 FROM cubiertas WHERE estado = 'en_uso' AND truck_id = ? AND posicion = ?)");
    valores.push(v.truck_id, v.posicion);
  }
  if (condiciones.length === 0) return null;
  return db.prepare(`INSERT INTO taller_candado (ok) SELECT CASE WHEN ${condiciones.join(" AND ")} THEN 1 ELSE 0 END`).bind(...valores);
}

/**
 * Las sentencias que escriben un plan (sin el candado ni el batch). `servicio`: el SQL que da el id del service que hace el movimiento
 * (por ejemplo `(SELECT MAX(id) FROM taller_services)` si se acaba de insertar en el mismo batch); con él los tramos y los balanceos
 * quedan ligados al service. `null`: el movimiento no es de un service.
 */
export function sentenciasDePlan(db: D1Database, plan: Plan, usuarioId: number | null, servicio: string | null = null): D1PreparedStatement[] {
  const sentencias: D1PreparedStatement[] = [];
  const svc = servicio ?? "NULL";
  const existentes = plan.cambios.filter((c) => c.id != null);
  // 1. Se liberan las posiciones (sin cambiar de camión ni de estado) para que un intercambio no choque con el índice único.
  for (const c of existentes) sentencias.push(db.prepare("UPDATE cubiertas SET posicion = NULL WHERE id = ? AND estado = 'en_uso'").bind(c.id));
  // 2. Se cierra el tramo donde estaba cada una.
  for (const c of existentes) {
    if (!c.cerrar) continue;
    sentencias.push(
      db
        .prepare(`UPDATE cubierta_tramos SET hasta = ?, km_hasta = ?, motivo = ?, service_cierra_id = ${svc} WHERE cubierta_id = ? AND hasta IS NULL`)
        .bind(c.cerrar.hasta, c.cerrar.km_hasta, c.cerrar.motivo, c.id),
    );
  }
  // 3. Cada cubierta queda como dice el plan, con la versión siguiente.
  for (const c of existentes) {
    const f = c.final;
    sentencias.push(
      db
        .prepare(
          `UPDATE cubiertas SET estado = ?, truck_id = ?, posicion = ?, km_inicial = ?, fecha_colocacion = ?, motivo_baja = ?,
                  fecha_baja = ?, version = version + 1, updated_at = datetime('now')
            WHERE id = ?`,
        )
        .bind(f.estado, f.truck_id, f.posicion, f.km_inicial, f.fecha_colocacion, f.motivo_baja, f.fecha_baja, c.id),
    );
  }
  // 4. Los tramos nuevos de las que ya existían, y las cubiertas nuevas (cargadas a mano) con el suyo.
  for (const c of existentes) {
    if (!c.abrir) continue;
    sentencias.push(
      db
        .prepare(`INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde, service_abre_id) VALUES (?, ?, ?, ?, ?, ${svc})`)
        .bind(c.id, c.abrir.truck_id, c.abrir.posicion, c.abrir.desde, c.abrir.km_desde),
    );
  }
  for (const c of plan.cambios.filter((x) => x.id == null)) {
    const f = c.final;
    sentencias.push(
      db
        .prepare(
          `INSERT INTO cubiertas (codigo, codigo_clave, modelo_id, estado, truck_id, posicion, km_inicial, fecha_colocacion, obs, precio_usd, km_previos, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(c.nueva?.codigo ?? null, claveDelCodigo(c.nueva?.codigo), c.nueva?.modelo_id, f.estado, f.truck_id, f.posicion, f.km_inicial, f.fecha_colocacion, c.nueva?.obs ?? "", c.nueva?.precio_usd ?? null, c.nueva?.km_previos ?? 0, usuarioId),
    );
    if (c.abrir) {
      // `last_insert_rowid()` es la cubierta recién insertada: la sentencia va pegada a su INSERT.
      sentencias.push(
        db
          .prepare(`INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde, service_abre_id) VALUES (last_insert_rowid(), ?, ?, ?, ?, ${svc})`)
          .bind(c.abrir.truck_id, c.abrir.posicion, c.abrir.desde, c.abrir.km_desde),
      );
    }
  }
  // 5. Los balanceos, a la cubierta que quedó en cada posición (ya con todos los movimientos aplicados).
  for (const b of plan.balanceos ?? []) {
    sentencias.push(
      db
        .prepare(
          `INSERT INTO cubierta_balanceos (cubierta_id, fecha, km, service_id)
           SELECT id, ?, ?, ${svc} FROM cubiertas WHERE estado = 'en_uso' AND truck_id = ? AND posicion = ?`,
        )
        .bind(b.fecha, b.km, b.truck_id, b.posicion),
    );
  }
  return sentencias;
}

/** Ejecuta el plan de un movimiento, una puesta o una rotación en un solo batch. */
export async function ejecutarPlan(db: D1Database, plan: Plan, usuarioId: number | null): Promise<void> {
  const guarda = candado(db, plan);
  const sentencias = [...(guarda ? [guarda] : []), ...sentenciasDePlan(db, plan, usuarioId)];
  if (guarda) sentencias.push(db.prepare(CANDADO_VACIO));
  await correr(db, sentencias);
}

/**
 * De los códigos de la lista, los de las cubiertas que ya existen, como están guardados ("TSM 01" aunque se haya escrito
 * "tsm1"): es lo que se le dice al usuario. Se compara por clave. `salvoId` es la cubierta que se está editando: no choca
 * consigo misma. D1 admite 100 parámetros por consulta: de a tandas.
 */
export async function codigosQueYaExisten(db: D1Database, codigos: string[], salvoId?: number): Promise<string[]> {
  const claves = [...new Set(codigos.map(claveDelCodigo).filter((k): k is string => k != null))];
  const hallados: string[] = [];
  for (let i = 0; i < claves.length; i += 90) {
    const tanda = claves.slice(i, i + 90);
    const { results } = await db
      .prepare(`SELECT codigo FROM cubiertas WHERE codigo_clave IN (${tanda.map(() => "?").join(",")}) AND id IS NOT ?`)
      .bind(...tanda, salvoId ?? null)
      .all<{ codigo: string }>();
    hallados.push(...(results ?? []).map((r) => r.codigo));
  }
  return hallados;
}

/** Da de alta una compra: una cubierta por código, todas en el stock, con su tramo de stock abierto. */
export async function altaDeCompra(db: D1Database, compra: CubiertaDeCompra[], usuarioId: number | null): Promise<void> {
  const sentencias: D1PreparedStatement[] = [];
  const POR_SENTENCIA = 9; // 10 parámetros por fila: 90 < 100
  for (let i = 0; i < compra.length; i += POR_SENTENCIA) {
    const tanda = compra.slice(i, i + POR_SENTENCIA);
    sentencias.push(
      db
        .prepare(
          `INSERT INTO cubiertas (codigo, codigo_clave, modelo_id, estado, obs, proveedor, comprada_el, precio_usd, km_previos, created_by) VALUES ${tanda.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
        )
        .bind(...tanda.flatMap((c) => [c.codigo, claveDelCodigo(c.codigo), c.modelo_id, c.estado, c.obs, c.proveedor, c.comprada_el, c.precio_usd, c.km_previos, usuarioId])),
    );
  }
  // Si la compra trae precio, pasa a ser el último precio de referencia del modelo (el de cada cubierta ya quedó en su fila).
  const precio = compra[0]?.precio_usd;
  if (precio != null) sentencias.push(db.prepare("UPDATE cubierta_modelos SET precio_usd = ? WHERE id = ?").bind(precio, compra[0].modelo_id));
  // Un solo INSERT para todos los tramos: las cubiertas de stock que todavía no tienen ninguno son las recién cargadas.
  sentencias.push(
    db.prepare(
      `INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde)
       SELECT id, NULL, NULL, COALESCE(comprada_el, date('now')), NULL FROM cubiertas
        WHERE estado IN ('stock_nueva', 'stock_usada') AND id NOT IN (SELECT cubierta_id FROM cubierta_tramos)`,
    ),
  );
  await correr(db, sentencias);
}

export interface DatosEditables {
  codigo: string | null;
  modelo_id: number;
  obs: string;
  proveedor: string | null;
  comprada_el: string | null;
  precio_usd: number | null;
  km_previos: number;
  estado?: "stock_nueva" | "stock_usada";
}

/** Edita los datos de una cubierta (no su lugar): con la versión que vio el usuario. */
export async function editarCubierta(db: D1Database, id: number, version: number, d: DatosEditables): Promise<void> {
  const sentencias = [
    db.prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM cubiertas WHERE id = ? AND version = ?) THEN 1 ELSE 0 END").bind(id, version),
    db
      .prepare(
        `UPDATE cubiertas SET codigo = ?, codigo_clave = ?, modelo_id = ?, obs = ?, proveedor = ?, comprada_el = ?, precio_usd = ?, km_previos = ?,
                estado = COALESCE(?, estado), version = version + 1, updated_at = datetime('now')
          WHERE id = ?`,
      )
      .bind(d.codigo, claveDelCodigo(d.codigo), d.modelo_id, d.obs, d.proveedor, d.comprada_el, d.precio_usd, d.km_previos, d.estado ?? null, id),
    db.prepare(CANDADO_VACIO),
  ];
  await correr(db, sentencias);
}

/** Saca del stock una cubierta que nunca se usó. Con la versión que vio el usuario. */
export async function eliminarCubiertaDeStock(db: D1Database, id: number, version: number): Promise<void> {
  const sentencias = [
    db
      .prepare(
        `INSERT INTO taller_candado (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM cubiertas WHERE id = ? AND version = ?) THEN 1 ELSE 0 END`,
      )
      .bind(id, version),
    db.prepare("DELETE FROM cubierta_balanceos WHERE cubierta_id = ?").bind(id),
    db.prepare("DELETE FROM cubierta_tramos WHERE cubierta_id = ?").bind(id),
    db.prepare("DELETE FROM cubiertas WHERE id = ?").bind(id),
    db.prepare(CANDADO_VACIO),
  ];
  await correr(db, sentencias);
}

/** Corrige un tramo del recorrido (fecha y km). Con la versión de la cubierta que vio el usuario; la cubierta sube de versión. */
export async function corregirTramo(db: D1Database, cubiertaId: number, version: number, tramoId: number, r: ResultadoDeCorreccion): Promise<void> {
  const sentencias = [
    db.prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM cubiertas WHERE id = ? AND version = ?) THEN 1 ELSE 0 END").bind(cubiertaId, version),
    db.prepare("UPDATE cubierta_tramos SET desde = ?, km_desde = ?, hasta = ?, km_hasta = ? WHERE id = ? AND cubierta_id = ?").bind(r.tramo.desde, r.tramo.km_desde, r.tramo.hasta, r.tramo.km_hasta, tramoId, cubiertaId),
    // Corregido a mano: ya no hace falta el aviso "revisar km" de ese tramo.
    db.prepare("DELETE FROM tramos_a_revisar WHERE tramo_id = ?").bind(tramoId),
    db
      .prepare(
        `UPDATE cubiertas SET fecha_colocacion = COALESCE(?, fecha_colocacion), km_inicial = COALESCE(?, km_inicial), fecha_baja = COALESCE(?, fecha_baja),
                version = version + 1, updated_at = datetime('now')
          WHERE id = ?`,
      )
      .bind(r.cubierta?.fecha_colocacion ?? null, r.cubierta?.km_inicial ?? null, r.fecha_baja, cubiertaId),
    db.prepare(CANDADO_VACIO),
  ];
  await correr(db, sentencias);
}

/** Deshace la carga de una cubierta sin más historia que su puesta: la borra, o la devuelve al stock. Con la versión que vio el usuario. */
export async function deshacerCarga(db: D1Database, cubiertaId: number, version: number, q: DeshacerCarga): Promise<void> {
  const sentencias = [
    db.prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM cubiertas WHERE id = ? AND version = ?) THEN 1 ELSE 0 END").bind(cubiertaId, version),
    db.prepare("DELETE FROM cubierta_balanceos WHERE cubierta_id = ?").bind(cubiertaId),
  ];
  if (q.que === "borrar") {
    sentencias.push(db.prepare("DELETE FROM cubierta_tramos WHERE cubierta_id = ?").bind(cubiertaId), db.prepare("DELETE FROM cubiertas WHERE id = ?").bind(cubiertaId));
  } else {
    sentencias.push(
      db.prepare("DELETE FROM cubierta_tramos WHERE id = ? AND cubierta_id = ?").bind(q.tramoAbierto, cubiertaId),
      db.prepare("UPDATE cubierta_tramos SET hasta = NULL, km_hasta = NULL, motivo = NULL, service_cierra_id = NULL WHERE id = ? AND cubierta_id = ?").bind(q.tramoDeStock, cubiertaId),
      db
        .prepare(
          `UPDATE cubiertas SET estado = 'stock_nueva', truck_id = NULL, posicion = NULL, km_inicial = NULL, fecha_colocacion = NULL,
                  version = version + 1, updated_at = datetime('now')
            WHERE id = ?`,
        )
        .bind(cubiertaId),
    );
  }
  sentencias.push(db.prepare(CANDADO_VACIO));
  await correr(db, sentencias);
}

/** Los tramos de las OTRAS cubiertas que estuvieron en esa posición de ese camión (para que una corrección no se cruce con ellas). */
export async function tramosDeLaPosicion(db: D1Database, truckId: number, posicion: number, salvoCubierta: number): Promise<{ tramo: { desde: string; hasta: string | null }; codigo: string | null }[]> {
  const { results } = await db
    .prepare("SELECT t.desde AS desde, t.hasta AS hasta, c.codigo AS codigo FROM cubierta_tramos t JOIN cubiertas c ON c.id = t.cubierta_id WHERE t.truck_id = ? AND t.posicion = ? AND t.cubierta_id != ?")
    .bind(truckId, posicion, salvoCubierta)
    .all<{ desde: string; hasta: string | null; codigo: string | null }>();
  return (results ?? []).map((r) => ({ tramo: { desde: r.desde, hasta: r.hasta }, codigo: r.codigo }));
}

export async function registrarBalanceo(db: D1Database, cubiertaId: number, fecha: string, km: number | null): Promise<void> {
  await db.prepare("INSERT INTO cubierta_balanceos (cubierta_id, fecha, km) VALUES (?, ?, ?)").bind(cubiertaId, fecha, km).run();
}

// ── La disposición de un camión ──

/** Las cubiertas colocadas en posiciones que el tipo nuevo no tiene (para no dejarlas sin lugar en el dibujo). */
export async function cubiertasQueQuedanFuera(db: D1Database, truckId: number, posicionesDelTipo: number): Promise<number> {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM cubiertas WHERE estado = 'en_uso' AND truck_id = ? AND posicion > ?")
    .bind(truckId, posicionesDelTipo)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

export async function setDisposicionTaller(db: D1Database, truckId: number, disposicion: string | null): Promise<void> {
  await db.prepare("UPDATE trucks SET disposicion_taller = ? WHERE id = ?").bind(disposicion, truckId).run();
}
