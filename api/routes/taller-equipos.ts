import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import { ESCRIBEN_EN_EL_TALLER, VEN_EL_TALLER } from "../../shared/taller/permisos";
import { esFechaDeDia } from "../../shared/taller/cubiertas-db";
import { ErrorDePlan } from "../../shared/taller/cubiertas-plan";
import { kmDeEquipoHoy } from "../../shared/taller/equipos";
import { listarEnganches, porRemolque } from "../repos/enganches";
import { aplicarEquipo, odometroConocido } from "../repos/taller-equipos";

/**
 * Equipos del Taller: qué tractor lleva a qué remolque (pedido de Raúl del 5/12). Los semirremolques y acoplados usan el tacógrafo
 * de su tractor para los km de sus cubiertas. Escriben el administrador, el encargado y el mecánico; el lector mira. No hay precios.
 */
const equipos = new Hono<{ Bindings: Env; Variables: Vars }>();
equipos.use("*", requireAuth);

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

async function cuerpo(c: Ctx): Promise<Record<string, any> | null> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
}

const numero = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const idOpcional = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) ? x : null);

function respuestaDeError(c: Ctx, e: unknown) {
  if (e instanceof ErrorDePlan) return fail(c, e.message, e.estado);
  throw e;
}

// GET /api/taller/equipos — todos los enganches (con su historia) y, de cada remolque, el contador de km de equipo de hoy.
equipos.get("/equipos", requireRole(...VEN_EL_TALLER), async (c) => {
  const [enganches, { results: camiones }] = await Promise.all([listarEnganches(c.env.DB), c.env.DB.prepare("SELECT id, odometer_km FROM trucks").all<{ id: number; odometer_km: number | null }>()]);
  const tacografo = new Map((camiones ?? []).map((t) => [t.id, t.odometer_km ?? 0]));
  const km_equipo_hoy = Object.fromEntries([...porRemolque(enganches)].map(([id, lista]) => [id, kmDeEquipoHoy(lista, (t) => tacografo.get(t))]));
  return ok(c, { enganches, km_equipo_hoy });
});

// GET /api/taller/equipos/odometro/:id?fecha=AAAA-MM-DD — el tacógrafo conocido de un tractor ese día (sin fecha, hoy), para precargar el diálogo.
equipos.get("/equipos/odometro/:id", requireRole(...VEN_EL_TALLER), async (c) => {
  const truck = Number(c.req.param("id"));
  const fecha = c.req.query("fecha") ?? new Date().toISOString().slice(0, 10);
  if (!Number.isInteger(truck)) return fail(c, "El vehículo tiene que ser un número.", 400);
  if (!esFechaDeDia(fecha)) return fail(c, "La fecha tiene que ser un día válido (AAAA-MM-DD).", 400);
  return ok(c, await odometroConocido(c.env.DB, truck, fecha));
});

async function cambiar(c: Ctx, desenganchar: boolean) {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const remolque_id = numero(b.remolque_id);
    if (remolque_id == null) throw new ErrorDePlan(400, "Falta decir cuál es el remolque.");
    const tractor_id = desenganchar ? null : (numero(b.tractor_id) ?? null);
    if (!desenganchar && tractor_id == null) throw new ErrorDePlan(400, "Falta decir con qué tractor se engancha.");
    const plan = await aplicarEquipo(
      c.env.DB,
      {
        remolque_id,
        tractor_id,
        fecha: b.fecha,
        km_tractor_nuevo: numero(b.km_tractor_nuevo),
        km_tractor_viejo: numero(b.km_tractor_viejo),
        visto: { abierto_del_remolque: idOpcional(b.visto?.abierto_del_remolque), abierto_del_tractor: idOpcional(b.visto?.abierto_del_tractor) },
      },
      c.get("user").id,
    );
    return ok(c, { avisos: plan.avisos, abrio: plan.abrir != null, cerro: plan.cerrar.length });
  } catch (e) {
    return respuestaDeError(c, e);
  }
}

// POST /api/taller/equipos/enganchar — engancha un remolque a un tractor (cambiando de tractor si ya tenía uno).
equipos.post("/equipos/enganchar", requireRole(...ESCRIBEN_EN_EL_TALLER), (c) => cambiar(c, false));

// POST /api/taller/equipos/desenganchar — el remolque queda sin tractor.
equipos.post("/equipos/desenganchar", requireRole(...ESCRIBEN_EN_EL_TALLER), (c) => cambiar(c, true));

export default equipos;
