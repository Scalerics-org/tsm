import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireRole } from "../middleware/auth";
import { esId } from "../lib/entrada";
import { ESCRIBEN_EN_EL_TALLER, VEN_EL_TALLER } from "../../shared/taller/permisos";
import { hoyEnUruguay } from "../../shared/vencimientos";
import * as repo from "../repos/taller-services";
import { getTruck, listTrucks } from "../repos/trucks";
import { costoDeMantenimiento, promedio } from "../../shared/taller/costo-mantenimiento";
import { ErrorDePlan, MENSAJE_DE_CONCURRENCIA } from "../../shared/taller/cubiertas-plan";
import * as repoCubiertas from "../repos/taller-cubiertas";
import { disposicionDeCamion } from "../../shared/taller/flota-real";
import { normalizarCodigo } from "../../shared/taller/cubiertas-db";
import { puedeEditarPrecios, puedeVerPrecios, segunQuienMira, sinCosto, sinPrecio } from "../../shared/taller/precios";
import { precioEscrito } from "../../shared/taller/costo-por-km";
import { SECCION_CUBIERTAS, etiquetaDeService, planearCubiertasDelService, posicionesDelanteras, type AccionDePosicion, type CubiertasDelServicePlaneadas } from "../../shared/taller/service-cubiertas";
import { esFechaDeDia } from "../../shared/taller/cubiertas-db";
import { kmDeCargaEnRemolque } from "../../shared/taller/equipos";
import { TIPOS_QUE_SE_COMPARTEN, cantidadEscrita, nombreDeInsumo, sirvePara, tipoDeInsumo, type Insumo } from "../../shared/taller/insumos";
import { planearService, tiposValidos } from "../../shared/taller/services-plan";

/**
 * Los services, los insumos (filtros y aceites) y los mecánicos del Taller. Los escriben el administrador, el encargado y
 * el mecánico; el lector los ve pero no escribe (igual que las cubiertas, decisión del 4/12).
 *
 * El celular manda la INTENCIÓN (tipos, ítems, fecha, km, quién lo hizo) y el servidor arma el resto
 * (`shared/taller/services-plan.ts`): el service, sus ítems y lo que sale del stock, en UN solo batch.
 */
const taller = new Hono<{ Bindings: Env; Variables: Vars }>();

/** Las ESCRITURAS (POST, PUT, PATCH, DELETE): sólo los que escriben en el Taller. Los GET usan `VER`. */
const PUEDEN = ESCRIBEN_EN_EL_TALLER;
/** Las LECTURAS (GET): también el lector, sólo para mirar. */
const VER = VEN_EL_TALLER;

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

async function cuerpo(c: Ctx): Promise<Record<string, any> | null> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
}

/** Un error del planificador se le dice tal cual al usuario; cualquier otro es un 500. */
function respuestaDeError(c: Ctx, e: unknown) {
  // Al guardar un service que mueve cubiertas, "se movió una cubierta" es lo que se le dice a quien lo está cargando.
  if (e instanceof ErrorDePlan && e.estado === 409 && e.message === MENSAJE_DE_CONCURRENCIA) return fail(c, "Otra persona movió una cubierta; recargá y probá de nuevo.", 409);
  if (e instanceof ErrorDePlan) return fail(c, e.message, e.estado);
  throw e;
}

const idDeLaRuta = (c: Ctx): number | null => {
  const id = Number(c.req.param("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const MENSAJE_SERVICE_CON_CUBIERTAS = "Este service movió cubiertas; para corregirlo, mové las cubiertas desde el dibujo.";

/**
 * Lo que se marcó en el dibujo de cubiertas, validado contra la base: el plan de movimientos y los ítems que lo cuentan. Los códigos
 * de las cubiertas nuevas no pueden repetirse (ni entre sí ni con las que ya hay).
 */
async function cubiertasDelService(c: Ctx, b: Record<string, any>, accionesPedidas: AccionDePosicion[]): Promise<CubiertasDelServicePlaneadas> {
  // El precio de una cubierta que se agrega lo pone quien puede (`shared/taller/precios.ts`); si lo manda otro, se ignora y queda sin precio.
  const acciones = puedeEditarPrecios(c.get("user").role) ? accionesPedidas : accionesPedidas.map((a) => (a?.nueva ? { ...a, nueva: sinPrecio(a.nueva) } : a));
  const truckId = typeof b.truck_id === "number" ? b.truck_id : null;
  const camion = truckId != null ? await getTruck(c.env.DB, truckId) : null;
  if (!camion || truckId == null) throw new ErrorDePlan(404, "El vehículo no existe.");
  if (typeof b.fecha !== "string" || !esFechaDeDia(b.fecha)) throw new ErrorDePlan(400, "Falta la fecha del service.");
  const km = Number(b.km);
  if (!Number.isFinite(km)) throw new ErrorDePlan(400, "Falta el kilometraje del service.");
  const nuevas = acciones.filter((a) => a?.nueva != null);
  for (const a of nuevas) {
    if (!(await repoCubiertas.getModelo(c.env.DB, Number(a.nueva?.modelo_id)))) throw new ErrorDePlan(400, "El modelo de la cubierta nueva no existe.");
  }
  const codigos = nuevas.map((a) => (typeof a.nueva?.codigo === "string" ? normalizarCodigo(a.nueva.codigo) : null)).filter((x): x is string => !!x);
  if (new Set(codigos).size !== codigos.length) throw new ErrorDePlan(409, "Hay dos cubiertas nuevas con el mismo código.");
  const [ocupado] = codigos.length > 0 ? await repoCubiertas.codigosQueYaExisten(c.env.DB, codigos) : [];
  if (ocupado) throw new ErrorDePlan(409, `Ya hay una cubierta con el código ${ocupado}.`);
  const { estado, enganches } = await repoCubiertas.estadoParaPlanear(c.env.DB);
  // El km del service es el del vehículo; el de sus cubiertas, en un remolque, es el contador de equipo (el del tacógrafo de su tractor).
  const kmDeCubiertas = camion.clase === "remolque" && acciones.length > 0 ? kmDeCargaEnRemolque(enganches.filter((e) => e.remolque_id === truckId), camion.plate, b.fecha, km) : km;
  const etiqueta = etiquetaDeService(tiposValidos(b.tipos), b.fecha);
  return planearCubiertasDelService(estado, { truck_id: truckId, fecha: b.fecha, km: kmDeCubiertas, etiqueta, acciones }, posicionesDelanteras(disposicionDeCamion(camion)));
}

const texto = (x: unknown): string => (typeof x === "string" ? x.trim() : "");

const rolDe = (c: Ctx) => c.get("user").role;

/** Un insumo como lo ve quien lo pide: con su precio sólo si puede verlo. */
const insumoParaMirar = <T extends { precio_usd?: unknown }>(c: Ctx, i: T | null) => (i && !puedeVerPrecios(rolDe(c)) ? sinPrecio(i) : i);

/** El precio que mandó quien escribe: `undefined` = no se toca, `null` = sin precio, número = ese. Al que no puede editar precios se le ignora. */
function precioDelCuerpo(c: Ctx, b: Record<string, any> | null): number | null | undefined {
  if (!b || !("precio_usd" in b) || !puedeEditarPrecios(rolDe(c))) return undefined;
  const p = precioEscrito(b.precio_usd);
  if (p === undefined) throw new ErrorDePlan(400, "El precio tiene que ser un número de dólares, cero o más.");
  return p;
}

// ── Mecánicos ──

taller.get("/mecanicos", requireRole(...VER), async (c) => ok(c, await repo.listMecanicos(c.env.DB)));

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

taller.get("/insumos", requireRole(...VER), async (c) => ok(c, segunQuienMira(rolDe(c), await repo.listInsumos(c.env.DB))));

taller.post("/insumos", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  const tipo = typeof b?.tipo === "string" ? tipoDeInsumo(b.tipo) : undefined;
  if (!tipo) return fail(c, "Elegí qué filtro o qué aceite es.", 400);
  if (tipo.legado) return fail(c, "Ese tipo ya no se usa para modelos nuevos: elegí el filtro de aire exterior o interior.", 400);
  const modelo = texto(b?.modelo);
  if (!modelo) return fail(c, "Falta el modelo.", 400);
  const marca = texto(b?.marca);
  if (modelo.length > 80 || marca.length > 80) return fail(c, "La marca o el modelo son demasiado largos (hasta 80 letras).", 400);
  try {
    const id = await repo.crearInsumo(c.env.DB, { clase: tipo.clase, tipo: tipo.id, marca, modelo, unidad: tipo.unidad, precio_usd: precioDelCuerpo(c, b) });
    return ok(c, insumoParaMirar(c, await repo.getInsumo(c.env.DB, id)), 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

/**
 * Los otros tipos para los que sirve un modelo: sólo los que su tipo puede compartir (caja <-> diferencial), sin repetir, y no se
 * puede sacar uno que algún camión todavía usa con este modelo. Devuelve la lista limpia o el mensaje de error.
 */
async function validarTiposExtra(db: D1Database, actual: Insumo, x: unknown): Promise<string[] | string> {
  if (!Array.isArray(x) || x.some((t) => typeof t !== "string")) return "Los otros tipos tienen que ser una lista.";
  const posibles = TIPOS_QUE_SE_COMPARTEN[actual.tipo] ?? [];
  const lista = [...new Set(x as string[])];
  if (lista.some((t) => !posibles.includes(t))) return "Ese modelo no puede servir para ese otro tipo.";
  const asignados = (await repo.listAsignaciones(db)).filter((a) => a.insumo_id === actual.id && a.tipo !== actual.tipo).map((a) => a.tipo);
  const enUso = asignados.find((t) => !lista.includes(t));
  if (enUso) return `Hay camiones que lo usan como «${tipoDeInsumo(enUso)?.nombre ?? enUso}»: sacalos de ahí antes de quitar ese tipo.`;
  return lista;
}

taller.patch("/insumos/:id", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const actual = id != null ? await repo.getInsumo(c.env.DB, id) : null;
  if (!actual || id == null) return fail(c, "El insumo no existe.", 404);
  const b = await cuerpo(c);
  const modelo = b && "modelo" in b ? texto(b.modelo) : actual.modelo;
  const marca = b && "marca" in b ? texto(b.marca) : actual.marca;
  if (!modelo || modelo.length > 80 || marca.length > 80) return fail(c, "La marca o el modelo no son válidos.", 400);
  let extras: string[] | undefined;
  if (b && "tipos_extra" in b) {
    const error = await validarTiposExtra(c.env.DB, actual, b.tipos_extra);
    if (typeof error === "string") return fail(c, error, 400);
    extras = error;
  }
  try {
    if (extras) await repo.guardarTiposExtra(c.env.DB, id, extras);
    await repo.editarInsumo(c.env.DB, id, { marca, modelo, activo: b?.activo == null ? actual.activo : !!b.activo, precio_usd: precioDelCuerpo(c, b) });
    return ok(c, insumoParaMirar(c, await repo.getInsumo(c.env.DB, id)));
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

taller.get("/insumos/:id/movimientos", requireRole(...VER), async (c) => {
  const id = idDeLaRuta(c);
  if (id == null || !(await repo.getInsumo(c.env.DB, id))) return fail(c, "El insumo no existe.", 404);
  return ok(c, segunQuienMira(rolDe(c), await repo.movimientosDeInsumo(c.env.DB, id)));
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
  try {
    // El precio sólo viaja con una compra: un ajuste no cuesta nada.
    const precio = tipo === "compra" ? precioDelCuerpo(c, b) : undefined;
    await repo.moverStock(c.env.DB, { insumo_id: id, fecha, cantidad, obs: obs || "Compra", precio_usd: precio }, c.get("user").id);
    return ok(c, insumoParaMirar(c, await repo.getInsumo(c.env.DB, id)), 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// «Pasar a otro modelo» (SCAL-313): una carga que quedó en el modelo equivocado. Resta en este y suma en el de destino (activo, de la
// misma clase y tipo), los dos como ajuste y en un solo batch.
taller.post("/insumos/:id/pasar", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const desde = id != null ? await repo.getInsumo(c.env.DB, id) : null;
  if (!desde || id == null) return fail(c, "El insumo no existe.", 404);
  const b = await cuerpo(c);
  if (!esId(b?.hacia)) return fail(c, "Elegí a qué modelo se pasa.", 400);
  const hacia = await repo.getInsumo(c.env.DB, b.hacia);
  if (!hacia) return fail(c, "El modelo de destino no existe.", 404);
  if (hacia.id === desde.id) return fail(c, "El modelo de destino tiene que ser otro.", 400);
  if (!hacia.activo) return fail(c, "El modelo de destino está dado de baja.", 400);
  if (hacia.clase !== desde.clase || hacia.tipo !== desde.tipo) return fail(c, "Sólo se puede pasar a otro modelo del mismo tipo.", 400);
  const cantidad = cantidadEscrita(b?.cantidad);
  if (cantidad === undefined) return fail(c, "La cantidad tiene que ser un número mayor que cero.", 400);
  const fecha = b?.fecha == null || b.fecha === "" ? hoyEnUruguay() : b.fecha;
  if (!esFechaDeDia(fecha)) return fail(c, "La fecha tiene que ser un día (AAAA-MM-DD).", 400);
  const obs = texto(b?.obs).slice(0, 400);
  if (!obs) return fail(c, "Contá por qué se pasa (por ejemplo «Cargué en el modelo equivocado»).", 400);
  const redondeada = Math.round(cantidad * 100) / 100;
  await repo.pasarStock(
    c.env.DB,
    {
      desde: desde.id,
      hacia: hacia.id,
      fecha,
      cantidad: redondeada,
      obsSale: `Pasó a ${nombreDeInsumo(hacia)}: ${obs}`.slice(0, 500),
      obsEntra: `Vino de ${nombreDeInsumo(desde)}: ${obs}`.slice(0, 500),
    },
    c.get("user").id,
  );
  return ok(c, { desde: insumoParaMirar(c, await repo.getInsumo(c.env.DB, desde.id)), hacia: insumoParaMirar(c, await repo.getInsumo(c.env.DB, hacia.id)) }, 201);
});

// ── Qué insumo usa cada camión ──

// Todas las asignaciones juntas: la pantalla de "Nuevo service" y la de Flota las leen de una vez.
taller.get("/asignaciones", requireRole(...VER), async (c) => ok(c, await repo.listAsignaciones(c.env.DB)));

taller.get("/camiones/:id/insumos", requireRole(...VER), async (c) => {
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
    if (!sirvePara(insumo, a.tipo)) return fail(c, `«${insumo.modelo}» no es de ese tipo.`, 400);
    cambios.push({ tipo: a.tipo, insumo_id: insumo.id });
  }
  await repo.guardarAsignaciones(c.env.DB, id, cambios);
  return ok(c, await repo.listAsignaciones(c.env.DB, id));
});

/** Cuántas de esas matrículas existen. D1 acepta hasta 100 parámetros por consulta, así que se cuenta de a tandas. */
const TANDA_DE_MATRICULAS = 50;
const MAX_MATRICULAS_POR_MODELO = 500;
async function cuantosCamionesExisten(db: D1Database, ids: number[]): Promise<number> {
  let existen = 0;
  for (let i = 0; i < ids.length; i += TANDA_DE_MATRICULAS) {
    const tanda = ids.slice(i, i + TANDA_DE_MATRICULAS);
    const { results } = await db.prepare(`SELECT id FROM trucks WHERE id IN (${tanda.map(() => "?").join(",")})`).bind(...tanda).all<{ id: number }>();
    existen += (results ?? []).length;
  }
  return existen;
}

// PUT /insumos/:id/camiones { truck_ids: [...] }: las matrículas que usan este modelo, la lista COMPLETA. Las que se agregan se asignan
// (reemplazando el modelo que tuvieran de ese tipo), las que faltan quedan sin asignar. Contesta cuáles cambiaron de modelo.
taller.put("/insumos/:id/camiones", requireRole(...PUEDEN), async (c) => {
  const id = idDeLaRuta(c);
  const insumo = id != null ? await repo.getInsumo(c.env.DB, id) : null;
  if (!insumo || id == null) return fail(c, "El modelo no existe.", 404);
  const b = await cuerpo(c);
  if (!Array.isArray(b?.truck_ids)) return fail(c, "Falta la lista de matrículas.", 400);
  // Un tope razonable (la flota entera cabe de sobra): sin él, una lista enorme arma un IN gigante.
  if (b.truck_ids.length > MAX_MATRICULAS_POR_MODELO) return fail(c, "Son demasiadas matrículas en un solo pedido.", 400);
  const ids: number[] = [];
  for (const t of b.truck_ids) {
    if (!esId(t)) return fail(c, "Hay una matrícula que no es válida.", 400);
    if (!ids.includes(t)) ids.push(t);
  }
  if ((await cuantosCamionesExisten(c.env.DB, ids)) !== ids.length) return fail(c, "Hay una matrícula que no existe.", 400);
  if (!insumo.activo && ids.length > 0) return fail(c, "El modelo está de baja: no se le pueden asignar matrículas.", 400);
  // `tipo` (opcional): para qué tipo se asignan. Por defecto el principal del modelo; un modelo compartido (caja y diferencial) también se
  // puede asignar por su tipo extra. Sólo se tocan las asignaciones de ESE tipo: guardar las de caja no borra las de diferencial.
  const tipoDeLaAsignacion = b.tipo == null ? insumo.tipo : b.tipo;
  if (typeof tipoDeLaAsignacion !== "string" || !sirvePara(insumo, tipoDeLaAsignacion)) return fail(c, "Ese modelo no sirve para ese tipo.", 400);
  const cambiaron = await repo.asignarCamionesAlInsumo(c.env.DB, id, tipoDeLaAsignacion, ids);
  return ok(c, { asignaciones: await repo.listAsignaciones(c.env.DB), cambiaron });
});

// ── Costo de mantenimiento por km (filtros y aceites): real y estimado, por vehículo y el promedio de la flota ──

// Sólo lo ven quienes ven precios (administrador, mecánico y lector): el encargado recibe 403. Se calcula entero acá: la pantalla sólo lo muestra.
taller.get("/costo-mantenimiento", requireRole(...VER), async (c) => {
  if (!puedeVerPrecios(rolDe(c))) return fail(c, "No tenés acceso a los precios.", 403);
  const [camiones, services, insumos] = await Promise.all([listTrucks(c.env.DB), repo.listServices(c.env.DB), repo.listInsumos(c.env.DB)]);
  const vigentes = insumos.map((i) => ({ id: i.id, tipo: i.tipo, precio_usd: i.precio_usd ?? null }));
  const porCamion = new Map<number, typeof services>();
  for (const s of services) porCamion.set(s.truck_id, [...(porCamion.get(s.truck_id) ?? []), s]);
  const filas = camiones.map((t) => {
    const base = disposicionDeCamion(t).intervaloServiceKm;
    const cada = base == null ? null : (t.intervalo_service_km ?? base);
    return { truck_id: t.id, patente: t.plate, ...costoDeMantenimiento(porCamion.get(t.id) ?? [], cada, vigentes) };
  });
  return ok(c, { camiones: filas, promedio_real: promedio(filas.map((f) => f.real.usd_por_km)), promedio_estimado: promedio(filas.map((f) => f.estimado.usd_por_km)) });
});

// ── Services ──

taller.get("/services", requireRole(...VER), async (c) => {
  const q = c.req.query("truck_id");
  const truckId = q == null ? undefined : Number(q);
  if (truckId !== undefined && (!Number.isInteger(truckId) || truckId <= 0)) return fail(c, "El camión no es válido.", 400);
  const services = await repo.listServices(c.env.DB, truckId);
  return ok(c, puedeVerPrecios(rolDe(c)) ? services : services.map(sinCosto));
});

taller.get("/services/:id", requireRole(...VER), async (c) => {
  const id = idDeLaRuta(c);
  const s = id != null ? await repo.getService(c.env.DB, id) : null;
  return s ? ok(c, puedeVerPrecios(rolDe(c)) ? s : sinCosto(s)) : fail(c, "El service no existe.", 404);
});

taller.post("/services", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "No se entiende el service.", 400);
  try {
    const truckId = typeof b.truck_id === "number" ? b.truck_id : null;
    const acciones = Array.isArray(b.cubiertas) ? (b.cubiertas as AccionDePosicion[]) : [];
    const cubiertas = acciones.length > 0 ? await cubiertasDelService(c, b, acciones) : null;
    // Los ítems de cubiertas los arma el servidor desde lo marcado en el dibujo: los que vengan sueltos se ignoran.
    const items = cubiertas ? [...(Array.isArray(b.items) ? b.items.filter((i: any) => i?.seccion !== SECCION_CUBIERTAS) : []), ...cubiertas.items] : b.items;
    const plan = planearService({ ...b, items }, await repo.contextoDeService(c.env.DB, truckId, null, hoyEnUruguay()));
    const id = cubiertas ? await repo.crearServiceConCubiertas(c.env.DB, plan, cubiertas.plan, c.get("user").id) : await repo.crearService(c.env.DB, plan, c.get("user").id);
    return ok(c, { id, avisos: [...plan.avisos, ...(cubiertas?.plan.avisos ?? [])] }, 201);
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
    if (Array.isArray(b.cubiertas) && b.cubiertas.length > 0) throw new ErrorDePlan(400, "Las cubiertas se mueven al cargar un service nuevo, no al editar uno.");
    const truckId = typeof b.truck_id === "number" ? b.truck_id : actual.truck_id;
    const movio = await repo.movioCubiertas(c.env.DB, id);
    if (movio && truckId !== actual.truck_id) throw new ErrorDePlan(409, MENSAJE_SERVICE_CON_CUBIERTAS);
    const items = movio && Array.isArray(b.items) ? b.items.filter((i: any) => i?.seccion !== SECCION_CUBIERTAS) : b.items;
    const plan = planearService({ ...b, truck_id: truckId, items }, await repo.contextoDeService(c.env.DB, truckId, id, hoyEnUruguay()));
    // Los repuestos se descuentan al cargar el service, no al editarlo (editar no devuelve ni saca nada del stock de Repuestos).
    if (plan.repuestos.length > 0) throw new ErrorDePlan(400, "Los repuestos se descuentan al cargar la reparación, no al editarla.");
    await repo.editarService(c.env.DB, id, b.version, plan, c.get("user").id, movio);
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
    if (await repo.movioCubiertas(c.env.DB, id)) throw new ErrorDePlan(409, MENSAJE_SERVICE_CON_CUBIERTAS);
    await repo.borrarService(c.env.DB, id, version);
    return ok(c, { id });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

export default taller;
