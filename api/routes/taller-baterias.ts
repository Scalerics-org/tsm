import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireRole } from "../middleware/auth";
import { esId } from "../lib/entrada";
import { ESCRIBEN_EN_EL_TALLER, VEN_EL_TALLER } from "../../shared/taller/permisos";
import { puedeEditarPrecios, segunQuienMira } from "../../shared/taller/precios";
import { ErrorDePlan } from "../../shared/taller/cubiertas-plan";
import { hoyEnUruguay } from "../../shared/vencimientos";
import { cambiarCantidad, cargarYaPuesta, crearModelo, darDeAlta, listarBaterias, ponerBateria, sacarBateria, validarAlta, validarModelo } from "../repos/taller-baterias";

/**
 * Baterías del Taller (SCAL-235): modelos, stock, qué lleva cada vehículo y la historia de cada puesta. Escriben el administrador, el
 * encargado y el mecánico; el lector mira. El precio de compra lo ven admin, mecánico y lector; el encargado ni lo recibe ni lo carga.
 */
const baterias = new Hono<{ Bindings: Env; Variables: Vars }>();

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

async function cuerpo(c: Ctx): Promise<Record<string, any> | null> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
}

function respuestaDeError(c: Ctx, e: unknown) {
  if (e instanceof ErrorDePlan) return fail(c, e.message, e.estado);
  throw e;
}

// GET /api/taller/baterias — modelos, baterías (con su estado y precio según quién mira), historia y cuántas lleva cada vehículo.
baterias.get("/baterias", requireRole(...VEN_EL_TALLER), async (c) => {
  const t = await listarBaterias(c.env.DB);
  return ok(c, { ...t, baterias: segunQuienMira(c.get("user").role, t.baterias), hoy: hoyEnUruguay() });
});

// POST /api/taller/baterias/modelos — un modelo nuevo (marca, amperes, meses de garantía; por defecto 18).
baterias.post("/baterias/modelos", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    return ok(c, { id: await crearModelo(c.env.DB, validarModelo(b)) }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/baterias — el alta de una o varias baterías de un modelo (a stock).
baterias.post("/baterias", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const user = c.get("user");
    const cargadas = await darDeAlta(c.env.DB, validarAlta(b, hoyEnUruguay(), puedeEditarPrecios(user.role)), user.id);
    return ok(c, { cargadas }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/baterias/poner — pone una batería de stock en una posición libre de un vehículo.
baterias.post("/baterias/poner", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  // El vehículo y la batería llegan a un bind: tienen que ser ids de verdad (entero positivo), no cualquier cosa que mande el cliente.
  if (!esId(b.truck_id)) return fail(c, "Elegí el vehículo.", 400);
  if (!esId(b.bateria_id)) return fail(c, "Elegí la batería.", 400);
  try {
    await ponerBateria(
      c.env.DB,
      {
        bateria_id: b.bateria_id,
        truck_id: b.truck_id,
        posicion: b.posicion,
        fecha: b.fecha,
        donde: b.donde,
        mecanico_id: b.mecanico_id,
        mecanico_texto: b.mecanico_texto,
        driver_id: b.driver_id,
        chofer_texto: b.chofer_texto,
        version: b.version,
      },
      hoyEnUruguay(),
      c.get("user").id,
    );
    return ok(c, { ok: true }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/baterias/ya-puesta — carga una batería que ya está puesta en un vehículo (modelo existente o nuevo), en un solo guardado.
baterias.post("/baterias/ya-puesta", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const user = c.get("user");
    await cargarYaPuesta(c.env.DB, b, hoyEnUruguay(), puedeEditarPrecios(user.role), user.id);
    return ok(c, { ok: true }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

async function salida(c: Ctx, destinoFijo: "baja" | null) {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    await sacarBateria(c.env.DB, { bateria_id: b.bateria_id, destino: destinoFijo ?? b.destino, fecha: b.fecha, motivo: b.motivo, version: b.version }, hoyEnUruguay());
    return ok(c, { ok: true });
  } catch (e) {
    return respuestaDeError(c, e);
  }
}

// POST /api/taller/baterias/sacar — la saca del vehículo y la deja en stock (usada).
baterias.post("/baterias/sacar", requireRole(...ESCRIBEN_EN_EL_TALLER), (c) => salida(c, null));

// POST /api/taller/baterias/baja — la da de baja, con su motivo («se rompió en garantía»), puesta o en stock.
baterias.post("/baterias/baja", requireRole(...ESCRIBEN_EN_EL_TALLER), (c) => salida(c, "baja"));

// POST /api/taller/baterias/cantidad — cuántas baterías lleva un vehículo (0 a 4).
baterias.post("/baterias/cantidad", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    return ok(c, { cantidad: await cambiarCantidad(c.env.DB, b.truck_id, b.cantidad) });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

export default baterias;
