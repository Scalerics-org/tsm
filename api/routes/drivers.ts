import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import { ROLES, DRIVER_STATUS } from "../../shared/domain";
import { hashPassword } from "../lib/crypto";
import * as repo from "../repos/drivers";
import { motivoParaNoBorrarChofer } from "../lib/frenos-de-borrado";
import { MENSAJE_NO_ES_CAMION } from "../../shared/clase-vehiculo";
import { esRemolqueOMontacargas } from "../repos/trucks";
import { ETIQUETAS_CHOFER_NUEVOS, parseVencimientos } from "../../shared/vencimientos";

const CAMPOS_VENC_CHOFER = ["venc_permiso_puerto", "venc_carnet_salud"] as const;

const drivers = new Hono<{ Bindings: Env; Variables: Vars }>();
drivers.use("*", requireAuth);

// El lector la necesita para el filtro por chofer de Viajes, y el mecánico para los nombres del Taller; escribir
// choferes, no. Y para eso alcanza con quién es y si está activo: el teléfono, el documento y la licencia de cada chofer
// no son de ellos. El mecánico recibe además el camión asignado (el Taller muestra quién anda en cada camión) y los
// vencimientos (libreta, permiso de puerto, carnet de salud), que Rodrigo pidió el 28/11. Nunca el PIN (esta consulta no lo
// trae), ni el documento, el teléfono o el número de licencia, ni el viaje en curso: eso es de la oficina.
drivers.get("/", requireRole(ROLES.ENCARGADO, ROLES.ADMIN, ROLES.LECTOR, ROLES.MECANICO), async (c) => {
  const todos = await repo.listDrivers(c.env.DB);
  const rol = c.get("user").role;
  if (rol === ROLES.LECTOR) return ok(c, todos.map(({ id, name, status }) => ({ id, name, status })));
  if (rol === ROLES.MECANICO) {
    return ok(
      c,
      todos.map(
        ({ id, name, status, default_truck_id, default_truck_plate, license_expiry, venc_permiso_puerto, venc_carnet_salud }) => ({
          id,
          name,
          status,
          default_truck_id,
          default_truck_plate,
          license_expiry,
          venc_permiso_puerto,
          venc_carnet_salud,
        }),
      ),
    );
  }
  return ok(c, todos);
});

function parse(b: any): repo.DriverInput | null {
  if (!b || !b.name || !b.document) return null;
  return {
    name: String(b.name),
    document: String(b.document),
    license_number: String(b.license_number ?? ""),
    license_category: String(b.license_category ?? ""),
    license_expiry: String(b.license_expiry ?? ""),
    phone: String(b.phone ?? ""),
    status: b.status === DRIVER_STATUS.INACTIVO ? DRIVER_STATUS.INACTIVO : DRIVER_STATUS.ACTIVO,
    default_truck_id: b.default_truck_id ? Number(b.default_truck_id) : null,
  };
}

drivers.post("/", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const b = await c.req.json<any>().catch(() => null);
  const input = parse(b);
  if (!input) return fail(c, "Nombre y documento son obligatorios", 400);
  if (input.default_truck_id && (await esRemolqueOMontacargas(c.env.DB, input.default_truck_id))) {
    return fail(c, MENSAJE_NO_ES_CAMION, 400);
  }
  // El chofer entra con la patente de su camión y este PIN: sin PIN no tiene con qué entrar.
  // El mensaje lo dice porque el formulario no marcaba el campo como obligatorio y el rechazo
  // no se veía en pantalla — "no puedo dar de alta al chofer del último camión".
  if (!b.pin || String(b.pin).length < 4) {
    return fail(c, "Sin PIN el chofer no puede entrar: poné uno de 4 dígitos o más.", 400);
  }
  const venc = parseVencimientos(b, CAMPOS_VENC_CHOFER, ETIQUETAS_CHOFER_NUEVOS);
  if ("error" in venc) return fail(c, venc.error, 400);
  const pinHash = await hashPassword(String(b.pin));
  const id = await repo.createDriver(c.env.DB, input, pinHash);
  await repo.setVencimientosChofer(c.env.DB, id, venc.values);
  return ok(c, await repo.getDriver(c.env.DB, id), 201);
});

drivers.put("/:id", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const id = Number(c.req.param("id"));
  const b = await c.req.json<any>().catch(() => null);
  const input = parse(b);
  if (!input) return fail(c, "Nombre y documento son obligatorios", 400);
  if (input.default_truck_id && (await esRemolqueOMontacargas(c.env.DB, input.default_truck_id))) {
    return fail(c, MENSAJE_NO_ES_CAMION, 400);
  }
  // Vacío significa "dejá el PIN como está". Un PIN corto NO es eso: antes se ignoraba en
  // silencio y la oficina se quedaba creyendo que lo había cambiado.
  const pin = b.pin == null ? "" : String(b.pin);
  if (pin !== "" && pin.length < 4) {
    return fail(c, "El PIN nuevo tiene que tener 4 dígitos o más. Dejalo vacío para no cambiarlo.", 400);
  }
  // Cambiarle el PIN a un chofer que ya existe es entrar a la app como él: operaciones da de
  // alta y corrige choferes, pero el PIN de uno que ya anda lo cambia un admin. Si no, cualquier
  // encargado podía cargar viajes y km a nombre de otro sin que quedara rastro de quién fue.
  if (pin !== "" && c.get("user").role !== ROLES.ADMIN) {
    return fail(c, "Cambiarle el PIN a un chofer lo hace un admin.", 403);
  }
  const venc = parseVencimientos(b, CAMPOS_VENC_CHOFER, ETIQUETAS_CHOFER_NUEVOS);
  if ("error" in venc) return fail(c, venc.error, 400);
  await repo.updateDriver(c.env.DB, id, input);
  // Sólo los que vinieron: ver `setVencimientosChofer`.
  await repo.setVencimientosChofer(c.env.DB, id, venc.values);
  if (pin !== "") await repo.setPin(c.env.DB, id, await hashPassword(pin));
  return ok(c, await repo.getDriver(c.env.DB, id));
});

drivers.delete("/:id", requireRole(ROLES.ADMIN), async (c) => {
  const id = Number(c.req.param("id"));
  const motivo = motivoParaNoBorrarChofer(await repo.loAtadoAlChofer(c.env.DB, id));
  if (motivo) return fail(c, motivo, 409);
  await repo.deleteDriver(c.env.DB, id);
  return ok(c, { deleted: true });
});

export default drivers;
