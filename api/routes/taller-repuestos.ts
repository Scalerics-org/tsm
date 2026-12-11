import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import { ESCRIBEN_EN_EL_TALLER, VEN_EL_TALLER } from "../../shared/taller/permisos";
import { ErrorDePlan } from "../../shared/taller/cubiertas-plan";
import { hoyEnUruguay } from "../../shared/vencimientos";
import { darDeAltaRepuesto, editarRepuesto, listarRepuestos, moverRepuesto } from "../repos/taller-repuestos";

/**
 * Repuestos del Taller: piezas sueltas con nombre libre, cantidad, condición y observación. Escriben el administrador, el encargado y
 * el mecánico; el lector mira. No llevan precio.
 */
const repuestos = new Hono<{ Bindings: Env; Variables: Vars }>();
repuestos.use("*", requireAuth);

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

async function cuerpo(c: Ctx): Promise<Record<string, unknown> | null> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
}

function respuestaDeError(c: Ctx, e: unknown) {
  if (e instanceof ErrorDePlan) return fail(c, e.message, e.estado);
  throw e;
}

// GET /api/taller/repuestos — los repuestos con su existencia y la historia de entradas y salidas.
repuestos.get("/repuestos", requireRole(...VEN_EL_TALLER), async (c) => ok(c, { ...(await listarRepuestos(c.env.DB)), hoy: hoyEnUruguay() }));

// POST /api/taller/repuestos — el alta (suma si ya hay uno con ese nombre y esa condición).
repuestos.post("/repuestos", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    return ok(c, await darDeAltaRepuesto(c.env.DB, b, hoyEnUruguay(), c.get("user").id), 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/repuestos/movimiento — una entrada o una salida (con matrícula y observación opcionales).
repuestos.post("/repuestos/movimiento", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    await moverRepuesto(c.env.DB, b, hoyEnUruguay(), c.get("user").id);
    return ok(c, { ok: true }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/repuestos/editar — corregir el nombre o la observación.
repuestos.post("/repuestos/editar", requireRole(...ESCRIBEN_EN_EL_TALLER), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    await editarRepuesto(c.env.DB, b);
    return ok(c, { ok: true });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

export default repuestos;
