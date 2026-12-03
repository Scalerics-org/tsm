import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import { ROLES } from "../../shared/domain";
import { hoyEnUruguay } from "../../shared/vencimientos";
import * as repo from "../repos/taller-services";
import { getTruck } from "../repos/trucks";
import { ErrorDePlan } from "../../shared/taller/cubiertas-plan";
import { esFechaDeDia } from "../../shared/taller/cubiertas-db";
import { cantidadEscrita, tipoDeInsumo } from "../../shared/taller/insumos";
import { planearService, type EntradaDeService } from "../../shared/taller/services-plan";

/**
 * Los services, los insumos (filtros y aceites) y los mecánicos del Taller. Los ven y los escriben el administrador, el encargado y
 * el mecánico; el lector no entra al Taller (igual que las cubiertas).
 *
 * El celular manda la INTENCIÓN (tipos, ítems, fecha, km, quién lo hizo) y el servidor arma el resto
 * (`shared/taller/services-plan.ts`): el service, sus ítems y lo que sale del stock, en UN solo batch.
 */
const taller = new Hono<{ Bindings: Env; Variables: Vars }>();
taller.use("*", requireAuth);

const PUEDEN = [ROLES.ADMIN, ROLES.ENCARGADO, ROLES.MECANICO] as const;

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

async function cuerpo(c: Ctx): Promise<Record<string, any> | null> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
}

/** Un error del planificador se le dice tal cual al usuario; cualquier otro es un 500. */
function respuestaDeError(c: Ctx, e: unknown) {
  if (e instanceof ErrorDePlan) return fail(c, e.message, e.estado);
  throw e;
}

const idDeLaRuta = (c: Ctx): number | null => {
  const id = Number(c.req.param("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
};

const texto = (x: unknown): string => (typeof x === "string" ? x.trim() : "");

// ── Mecánicos ──

taller.get("/mecanicos", requireRole(...PUEDEN), async (c) => ok(c, await repo.listMecanicos(c.env.DB)));

taller.post("/mecanicos", requireRole(...PUEDEN), async (c) => {
  const nombre = texto((await cuerpo(c))?.nombre);
  if (!nombre) return fail(c, "Falta el nombre del mecánico.", 400);
  if (nombre.length > 80) return fail(c, "El nombre es demasiado largo (hasta 80 letras).", 400);
  try {
    const id = await repo.crearMecanico(c.env.DB, nombre);
    return ok(c, await repo.getMecanico(c.env.DB, id), 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

taller.patch("/mecanicos/:id", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const actual = id != null ? await repo.getMecanico(c.env.DB, id) : null;
  if (!actual || id == null) return fail(c, "El mecánico no existe.", 404);
  const b = await cuerpo(c);
  const nombre = b && "nombre" in b ? texto(b.nombre) : actual.nombre;
  if (!nombre || nombre.length > 80) return fail(c, "El nombre del mecánico no es válido.", 400);
  try {
    await repo.editarMecanico(c.env.DB, id, nombre, b?.activo == null ? actual.activo === 1 : !!b.activo);
    return ok(c, await repo.getMecanico(c.env.DB, id));
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// ── Insumos: modelos de filtro y tipos de aceite, con lo que hay ──

taller.get("/insumos", requireRole(...PUEDEN), async (c) => ok(c, await repo.listInsumos(c.env.DB)));

taller.post("/insumos", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  const tipo = typeof b?.tipo === "string" ? tipoDeInsumo(b.tipo) : undefined;
  if (!tipo) return fail(c, "Elegí qué filtro o qué aceite es.", 400);
  const modelo = texto(b?.modelo);
  if (!modelo) return fail(c, "Falta el modelo.", 400);
  const marca = texto(b?.marca);
  if (modelo.length > 80 || marca.length > 80) return fail(c, "La marca o el modelo son demasiado largos (hasta 80 letras).", 400);
  const id = await repo.crearInsumo(c.env.DB, { clase: tipo.clase, tipo: tipo.id, marca, modelo, unidad: tipo.unidad });
  return ok(c, await repo.getInsumo(c.env.DB, id), 201);
});

taller.patch("/insumos/:id", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const actual = id != null ? await repo.getInsumo(c.env.DB, id) : null;
  if (!actual || id == null) return fail(c, "El insumo no existe.", 404);
  const b = await cuerpo(c);
  const modelo = b && "modelo" in b ? texto(b.modelo) : actual.modelo;
  const marca = b && "marca" in b ? texto(b.marca) : actual.marca;
  if (!modelo || modelo.length > 80 || marca.length > 80) return fail(c, "La marca o el modelo no son válidos.", 400);
  await repo.editarInsumo(c.env.DB, id, { marca, modelo, activo: b?.activo == null ? actual.activo : !!b.activo });
  return ok(c, await repo.getInsumo(c.env.DB, id));
});

taller.get("/insumos/:id/movimientos", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  if (id == null || !(await repo.getInsumo(c.env.DB, id))) return fail(c, "El insumo no existe.", 404);
  return ok(c, await repo.movimientosDeInsumo(c.env.DB, id));
});

// Una compra (suma) o un ajuste (suma o resta, para corregir el conteo) del stock. Los usos los escribe el service.
taller.post("/insumos/:id/movimientos", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const insumo = id != null ? await repo.getInsumo(c.env.DB, id) : null;
  if (!insumo || id == null) return fail(c, "El insumo no existe.", 404);
  const b = await cuerpo(c);
  const tipo = b?.tipo;
  if (tipo !== "compra" && tipo !== "ajuste") return fail(c, "Tiene que ser una compra o un ajuste.", 400);
  const fecha = b?.fecha == null || b.fecha === "" ? hoyEnUruguay() : b.fecha;
  if (!esFechaDeDia(fecha)) return fail(c, "La fecha tiene que ser un día (AAAA-MM-DD).", 400);
  let cantidad: number | undefined;
  if (tipo === "compra") {
    cantidad = cantidadEscrita(b?.cantidad);
    if (cantidad === undefined) return fail(c, "La cantidad comprada tiene que ser un número mayor que cero.", 400);
  } else {
    const n = typeof b?.cantidad === "number" ? b.cantidad : Number(String(b?.cantidad ?? "").replace(",", "."));
    if (!Number.isFinite(n) || n === 0) return fail(c, "El ajuste tiene que ser un número distinto de cero (negativo si falta stock).", 400);
    cantidad = Math.round(n * 100) / 100;
  }
  const obs = texto(b?.obs).slice(0, 500);
  if (tipo === "ajuste" && !obs) return fail(c, "Contá por qué se ajusta (por ejemplo «conteo del depósito»).", 400);
  await repo.moverStock(c.env.DB, { insumo_id: id, fecha, cantidad, obs: obs || "Compra" }, c.get("user").id);
  return ok(c, await repo.getInsumo(c.env.DB, id), 201);
});

// ── Qué insumo usa cada camión ──

// Todas las asignaciones juntas: la pantalla de "Nuevo service" y la de Flota las leen de una vez.
taller.get("/asignaciones", requireRole(...PUEDEN), async (c) => ok(c, await repo.listAsignaciones(c.env.DB)));

taller.get("/camiones/:id/insumos", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  if (id == null || !(await getTruck(c.env.DB, id))) return fail(c, "Camión no encontrado.", 404);
  return ok(c, await repo.listAsignaciones(c.env.DB, id));
});

// PUT /camiones/:id/insumos { asignaciones: [{ tipo, insumo_id | null }] }: cambia lo que usa ese camión (null lo deja sin asignar).
taller.put("/camiones/:id/insumos", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  if (id == null || !(await getTruck(c.env.DB, id))) return fail(c, "Camión no encontrado.", 404);
  const b = await cuerpo(c);
  if (!Array.isArray(b?.asignaciones)) return fail(c, "Faltan las asignaciones.", 400);
  const insumos = new Map((await repo.listInsumos(c.env.DB)).map((i) => [i.id, i]));
  const cambios: { tipo: string; insumo_id: number | null }[] = [];
  for (const a of b.asignaciones) {
    if (typeof a?.tipo !== "string" || !tipoDeInsumo(a.tipo)) return fail(c, "Hay una asignación con un tipo que no existe.", 400);
    if (a.insumo_id == null) {
      cambios.push({ tipo: a.tipo, insumo_id: null });
      continue;
    }
    const insumo = typeof a.insumo_id === "number" ? insumos.get(a.insumo_id) : undefined;
    if (!insumo) return fail(c, "Hay una asignación con un insumo que no existe.", 400);
    if (insumo.tipo !== a.tipo) return fail(c, `«${insumo.modelo}» no es de ese tipo.`, 400);
    cambios.push({ tipo: a.tipo, insumo_id: insumo.id });
  }
  await repo.guardarAsignaciones(c.env.DB, id, cambios);
  return ok(c, await repo.listAsignaciones(c.env.DB, id));
});

// ── Services ──

taller.get("/services", requireRole(...PUEDEN), async (c) => {
  const q = c.req.query("truck_id");
  const truckId = q == null ? undefined : Number(q);
  if (truckId !== undefined && (!Number.isInteger(truckId) || truckId <= 0)) return fail(c, "El camión no es válido.", 400);
  return ok(c, await repo.listServices(c.env.DB, truckId));
});

taller.get("/services/:id", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const s = id != null ? await repo.getService(c.env.DB, id) : null;
  return s ? ok(c, s) : fail(c, "El service no existe.", 404);
});

taller.post("/services", requireRole(...PUEDEN), async (c) => {
  const b = (await cuerpo(c)) as EntradaDeService | null;
  if (!b) return fail(c, "No se entiende el service.", 400);
  try {
    const truckId = typeof b.truck_id === "number" ? b.truck_id : null;
    const plan = planearService(b, await repo.contextoDeService(c.env.DB, truckId, null, hoyEnUruguay()));
    const id = await repo.crearService(c.env.DB, plan, c.get("user").id);
    return ok(c, { id, avisos: plan.avisos }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// PATCH /services/:id { version, ...el service completo }: reemplaza datos, ítems y usos de stock. `version` es la que se vio.
taller.patch("/services/:id", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const actual = id != null ? await repo.getService(c.env.DB, id) : null;
  if (!actual || id == null) return fail(c, "El service no existe.", 404);
  const b = await cuerpo(c);
  if (!b || typeof b.version !== "number") return fail(c, "Falta la versión del service que se vio.", 400);
  if (b.version !== actual.version) return fail(c, repo.MENSAJE_SERVICE_CAMBIO, 409);
  try {
    const truckId = typeof b.truck_id === "number" ? b.truck_id : actual.truck_id;
    const plan = planearService({ ...b, truck_id: truckId }, await repo.contextoDeService(c.env.DB, truckId, id, hoyEnUruguay()));
    await repo.editarService(c.env.DB, id, b.version, plan, c.get("user").id);
    return ok(c, { id, avisos: plan.avisos });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// DELETE /services/:id?version=N: lo borra y devuelve al stock lo que había gastado, en un solo batch.
taller.delete("/services/:id", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const actual = id != null ? await repo.getService(c.env.DB, id) : null;
  if (!actual || id == null) return fail(c, "El service no existe.", 404);
  const version = Number(c.req.query("version"));
  if (!Number.isInteger(version)) return fail(c, "Falta la versión del service que se vio.", 400);
  try {
    await repo.borrarService(c.env.DB, id, version);
    return ok(c, { id });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

export default taller;
