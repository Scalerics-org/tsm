import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import { ESCRIBEN_EN_EL_TALLER, VEN_EL_TALLER } from "../../shared/taller/permisos";
import { puedeEditarPrecios, segunQuienMira } from "../../shared/taller/precios";
import * as repo from "../repos/taller-cubiertas";
import { planearCorreccionDeTramo, planearDeshacerCarga } from "../../shared/taller/correcciones";
import { ESTADO_CUBIERTA, esFechaDeDia, estaEnStock, normalizarCodigo } from "../../shared/taller/cubiertas-db";
import {
  ErrorDePlan,
  MENSAJE_DE_CONCURRENCIA,
  kmPreviosValido,
  precioValido,
  planearCompra,
  planearMovimiento,
  planearPoner,
  planearRotacion,
  type DestinoDeMovimiento,
  type Plan,
  type QueHacerConLaOcupante,
  type ReemplazoDeMovimiento,
  type Visto,
} from "../../shared/taller/cubiertas-plan";
import { planearVarias } from "../../shared/taller/varias";
import { kmDeCargaEnRemolque } from "../../shared/taller/equipos";

/**
 * Las cubiertas del Taller. Las mueven el administrador, el encargado y el mecánico; el lector las ve (con precios) pero no escribe (decisión del 4/12).
 *
 * El celular manda la INTENCIÓN ("mover la cubierta 12, que vi en la versión 3, a la posición 5 de otro camión") y nunca el
 * resultado: el servidor valida contra la base (`shared/taller/cubiertas-plan.ts`) y lo escribe en UN solo batch con candado.
 * Si lo que el usuario vio ya cambió, contesta 409 "recargá" en vez de pisar lo de otra persona.
 */
const taller = new Hono<{ Bindings: Env; Variables: Vars }>();
taller.use("*", requireAuth);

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
  if (e instanceof ErrorDePlan) return fail(c, e.message, e.estado);
  throw e;
}

const numero = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);

function visto(x: any): Visto | undefined {
  const id = numero(x?.id);
  const version = numero(x?.version);
  return id != null && version != null ? { id, version } : undefined;
}

function reemplazoDe(x: any): ReemplazoDeMovimiento | undefined {
  if (!x || x.tipo === "vacia") return undefined;
  if (x.tipo === "stock") {
    const v = visto(x.cubierta);
    if (!v) throw new ErrorDePlan(400, "Falta decir cuál es la cubierta del stock que se pone.");
    return { tipo: "stock", cubierta: v };
  }
  if (x.tipo === "manual") {
    const modelo_id = numero(x.modelo_id);
    if (modelo_id == null) throw new ErrorDePlan(400, "Elegí el modelo de la cubierta.");
    return { tipo: "manual", modelo_id, codigo: typeof x.codigo === "string" ? x.codigo : null };
  }
  throw new ErrorDePlan(400, "No se entiende qué cubierta poner en el lugar que quedó libre.");
}

function ocupadaDe(x: any): QueHacerConLaOcupante | undefined {
  if (x == null) return undefined;
  if (x === "intercambio" || x === "stock") return x;
  if (typeof x === "object" && typeof x.baja === "string") return { baja: x.baja };
  throw new ErrorDePlan(400, "No se entiende qué pasa con la cubierta que estaba en esa posición.");
}

type Contexto = Awaited<ReturnType<typeof repo.estadoParaPlanear>>;

/**
 * El km con el que sale una cubierta del camión donde está: el que escribió el usuario, o el odómetro de hoy. En un remolque el
 * usuario escribe el km del tacógrafo de SU TRACTOR ese día y acá se pasa al contador de equipo (`shared/taller/equipos.ts`);
 * si el remolque no tenía tractor esa fecha, 400. El odómetro de hoy de un remolque ya es su contador.
 */
function kmDe(b: Record<string, any>, { estado, camiones, enganches }: Contexto, cubiertaId: number | undefined, camionDirecto?: number): number {
  const camionId = camionDirecto ?? (cubiertaId != null ? (estado.cubierta(cubiertaId)?.truck_id ?? undefined) : undefined);
  const km = numero(b.km);
  if (km != null) {
    const camion = camionId != null ? camiones.get(camionId) : undefined;
    if (camion && camion.clase === "remolque" && esFechaDeDia(b.fecha)) {
      return kmDeCargaEnRemolque(enganches.filter((e) => e.remolque_id === camion.id), camion.plate, b.fecha, km);
    }
    return km;
  }
  if (b.km != null && b.km !== "") throw new ErrorDePlan(400, "El km tiene que ser un número.");
  const odometro = camionId != null ? estado.camion(camionId)?.odometro : undefined;
  return odometro ?? 0;
}

async function ejecutar(c: Ctx, plan: Plan) {
  await repo.ejecutarPlan(c.env.DB, plan, c.get("user").id);
  const afectadas = plan.cambios.map((x) => x.id).filter((x): x is number => x != null);
  return ok(c, { avisos: plan.avisos, cubiertas_afectadas: afectadas });
}

// ── Modelos ──

/** Quién pide: el precio sólo lo ve y lo escribe quien puede (`shared/taller/precios.ts`); para el resto no sale en el JSON ni se toma del pedido. */
const rolDe = (c: Ctx): string => c.get("user").role;

taller.get("/modelos", requireRole(...VER), async (c) => ok(c, segunQuienMira(rolDe(c), await repo.listModelos(c.env.DB))));

function datosDeModelo(b: Record<string, any> | null): { nombre: string; medida: string } | null {
  const nombre = typeof b?.nombre === "string" ? b.nombre.trim() : "";
  if (!nombre) return null;
  return { nombre, medida: typeof b?.medida === "string" ? b.medida.trim() : "" };
}

taller.post("/modelos", requireRole(...PUEDEN), async (c) => {
  const body = await cuerpo(c);
  const d = datosDeModelo(body);
  if (!d) return fail(c, "Falta el nombre del modelo.", 400);
  try {
    const precio = puedeEditarPrecios(rolDe(c)) ? precioValido(body?.precio_usd) : null;
    const id = await repo.crearModelo(c.env.DB, d.nombre, d.medida, precio);
    return ok(c, segunQuienMira(rolDe(c), [(await repo.getModelo(c.env.DB, id))!])[0], 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

taller.patch("/modelos/:id", requireRole(...PUEDEN), async (c) => {
  const id = Number(c.req.param("id"));
  const actual = Number.isInteger(id) ? await repo.getModelo(c.env.DB, id) : null;
  if (!actual) return fail(c, "El modelo no existe.", 404);
  const b = await cuerpo(c);
  const d = datosDeModelo({ nombre: actual.nombre, medida: actual.medida, ...b });
  if (!d) return fail(c, "Falta el nombre del modelo.", 400);
  try {
    const precio = b && "precio_usd" in b && puedeEditarPrecios(rolDe(c)) ? precioValido(b.precio_usd) : actual.precio_usd;
    await repo.editarModelo(c.env.DB, id, d.nombre, d.medida, b?.activo == null ? actual.activo === 1 : !!b.activo, precio);
    return ok(c, segunQuienMira(rolDe(c), [(await repo.getModelo(c.env.DB, id))!])[0]);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// ── Lectura ──

// GET /api/taller/cubiertas?grupo=stock|en_uso|baja&truck_id=N&q=tsm1 — con recorrido, km recorridos y color. `q` busca por código, por clave.
taller.get("/cubiertas", requireRole(...VER), async (c) => {
  const grupo = c.req.query("grupo");
  if (grupo != null && grupo !== "stock" && grupo !== "en_uso" && grupo !== "baja") return fail(c, "El grupo tiene que ser stock, en_uso o baja.", 400);
  const truck = c.req.query("truck_id");
  const truck_id = truck == null ? undefined : Number(truck);
  if (truck != null && !Number.isInteger(truck_id)) return fail(c, "El camión tiene que ser un número.", 400);
  return ok(c, segunQuienMira(rolDe(c), await repo.listarCubiertas(c.env.DB, { grupo: grupo ?? undefined, truck_id, q: c.req.query("q") ?? undefined })));
});

taller.get("/cubiertas/:id", requireRole(...VER), async (c) => {
  const id = Number(c.req.param("id"));
  const [una] = Number.isInteger(id) ? await repo.listarCubiertas(c.env.DB, { id }) : [];
  return una ? ok(c, segunQuienMira(rolDe(c), [una])[0]) : fail(c, "La cubierta no existe.", 404);
});

// ── Escritura ──

// POST /api/taller/cubiertas/compras — el alta de una compra: modelo, fecha, proveedor y un código por cubierta.
taller.post("/cubiertas/compras", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const compra = planearCompra({
      modelo_id: numero(b.modelo_id) as number,
      fecha: b.fecha,
      proveedor: typeof b.proveedor === "string" ? b.proveedor : "",
      estado: b.estado === "usada" ? "usada" : "nueva",
      obs: typeof b.obs === "string" ? b.obs : "",
      codigos: Array.isArray(b.codigos) ? b.codigos : [],
      precio_usd: puedeEditarPrecios(rolDe(c)) ? b.precio_usd : null,
      km_previos: b.km_previos,
    });
    if (!(await repo.getModelo(c.env.DB, compra[0].modelo_id))) throw new ErrorDePlan(400, "El modelo no existe.");
    const repetidos = await repo.codigosQueYaExisten(c.env.DB, compra.map((x) => x.codigo).filter((x): x is string => x != null));
    if (repetidos.length > 0) {
      const lista = [...new Set(repetidos)].slice(0, 5).join(", ");
      throw new ErrorDePlan(409, `Ya hay ${repetidos.length === 1 ? "una cubierta" : "cubiertas"} con ${repetidos.length === 1 ? "el código" : "los códigos"} ${lista}${repetidos.length > 5 ? "…" : ""}.`);
    }
    await repo.altaDeCompra(c.env.DB, compra, c.get("user").id);
    return ok(c, { cargadas: compra.length }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/cubiertas/poner — una del stock, o una nueva (carga inicial), en una posición vacía.
taller.post("/cubiertas/poner", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const ctx = await repo.estadoParaPlanear(c.env.DB);
    const { estado } = ctx;
    const truck_id = numero(b.truck_id);
    const nueva = b.nueva && typeof b.nueva === "object" ? { modelo_id: numero(b.nueva.modelo_id) as number, codigo: b.nueva.codigo, obs: b.nueva.obs, precio_usd: puedeEditarPrecios(rolDe(c)) ? b.nueva.precio_usd : null, km_previos: b.nueva.km_previos } : undefined;
    if (nueva?.codigo != null && typeof nueva.codigo === "string") {
      const normal = normalizarCodigo(nueva.codigo);
      const [ocupado] = normal ? await repo.codigosQueYaExisten(c.env.DB, [normal]) : [];
      if (ocupado) throw new ErrorDePlan(409, `Ya hay una cubierta con el código ${ocupado}.`);
    }
    const plan = planearPoner(estado, {
      truck_id: truck_id as number,
      posicion: numero(b.posicion) as number,
      fecha: b.fecha,
      km: kmDe(b, ctx, undefined, truck_id),
      cubierta: visto(b.cubierta),
      nueva,
    });
    return await ejecutar(c, plan);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

function destinoDe(x: any): DestinoDeMovimiento {
  if (x?.tipo === "stock") return { tipo: "stock" };
  if (x?.tipo === "baja") return { tipo: "baja", motivo: x.motivo };
  if (x?.tipo === "mover") {
    const ocupante = x.ocupante == null ? null : (visto(x.ocupante) ?? null);
    if (x.ocupante != null && !ocupante) throw new ErrorDePlan(400, "Falta la versión de la cubierta que está en el destino.");
    return { tipo: "mover", truck_id: numero(x.truck_id) as number, posicion: numero(x.posicion) as number, ocupante, ocupada: ocupadaDe(x.ocupada) };
  }
  throw new ErrorDePlan(400, "Falta decir qué pasa con la cubierta.");
}

async function movimiento(c: Ctx, destinoFijo?: (b: Record<string, any>) => DestinoDeMovimiento) {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const ctx = await repo.estadoParaPlanear(c.env.DB);
    const { estado } = ctx;
    const cubierta = visto(b.cubierta);
    if (!cubierta) throw new ErrorDePlan(400, "Falta decir cuál es la cubierta.");
    const plan = planearMovimiento(estado, {
      cubierta,
      km: kmDe(b, ctx, cubierta.id),
      fecha: b.fecha,
      obs: typeof b.obs === "string" ? b.obs : "",
      destino: destinoFijo ? destinoFijo(b) : destinoDe(b.destino),
      reemplazo: reemplazoDe(b.reemplazo),
    });
    return await ejecutar(c, plan);
  } catch (e) {
    return respuestaDeError(c, e);
  }
}

// POST /api/taller/cubiertas/varias — sacar varias de un vehículo y poner otras en las posiciones elegidas, todo en UN batch con candado.
taller.post("/cubiertas/varias", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const ctx = await repo.estadoParaPlanear(c.env.DB);
    const { estado } = ctx;
    const truck_id = numero(b.truck_id);
    if (truck_id == null) throw new ErrorDePlan(400, "Falta decir el vehículo.");
    let sacar: Parameters<typeof planearVarias>[1]["sacar"];
    if (b.sacar != null) {
      const lista = Array.isArray(b.sacar.cubiertas) ? b.sacar.cubiertas.map(visto) : [];
      if (lista.length === 0 || lista.some((x: Visto | undefined) => !x)) throw new ErrorDePlan(400, "Falta la versión de alguna de las cubiertas que se sacan.");
      const d = destinoDe(b.sacar.destino);
      if (d.tipo !== "stock" && d.tipo !== "baja") throw new ErrorDePlan(400, "Las cubiertas se sacan al stock o se dan de baja.");
      sacar = { cubiertas: lista as Visto[], destino: d };
    }
    const codigosNuevos: string[] = [];
    const poner = Array.isArray(b.poner)
      ? b.poner.map((p: any) => {
          const nueva = p?.nueva && typeof p.nueva === "object" ? { modelo_id: numero(p.nueva.modelo_id) as number, codigo: p.nueva.codigo, obs: p.nueva.obs, precio_usd: puedeEditarPrecios(rolDe(c)) ? p.nueva.precio_usd : null, km_previos: p.nueva.km_previos } : undefined;
          const normal = typeof nueva?.codigo === "string" ? normalizarCodigo(nueva.codigo) : null;
          if (normal) codigosNuevos.push(normal);
          return { posicion: numero(p?.posicion) as number, cubierta: visto(p?.cubierta), nueva };
        })
      : undefined;
    if (codigosNuevos.length > 0) {
      const [ocupado] = await repo.codigosQueYaExisten(c.env.DB, codigosNuevos);
      if (ocupado) throw new ErrorDePlan(409, `Ya hay una cubierta con el código ${ocupado}.`);
    }
    const plan = planearVarias(estado, { truck_id, fecha: b.fecha, km: kmDe(b, ctx, undefined, truck_id), obs: typeof b.obs === "string" ? b.obs : "", sacar, poner });
    return await ejecutar(c, plan);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/cubiertas/mover — a otra posición del mismo camión o de otro (con intercambio, stock o baja si está ocupada).
taller.post("/cubiertas/mover", requireRole(...PUEDEN), (c) => movimiento(c));

// POST /api/taller/cubiertas/sacar — a stock usada.
taller.post("/cubiertas/sacar", requireRole(...PUEDEN), (c) => movimiento(c, () => ({ tipo: "stock" })));

// POST /api/taller/cubiertas/baja — fin de vida, mala maniobra, objeto u otro.
taller.post("/cubiertas/baja", requireRole(...PUEDEN), (c) => movimiento(c, (b) => ({ tipo: "baja", motivo: b.motivo })));

// POST /api/taller/cubiertas/rotar — intercambia dos posiciones del mismo camión.
taller.post("/cubiertas/rotar", requireRole(...PUEDEN), async (c) => {
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const ctx = await repo.estadoParaPlanear(c.env.DB);
    const { estado } = ctx;
    const truck_id = numero(b.truck_id);
    const a = visto(b.a);
    const otra = visto(b.b);
    if (!a || !otra) throw new ErrorDePlan(400, "Faltan las dos cubiertas a rotar.");
    const plan = planearRotacion(estado, { truck_id: truck_id as number, a, b: otra, fecha: b.fecha, km: kmDe(b, ctx, undefined, truck_id), obs: typeof b.obs === "string" ? b.obs : "" });
    return await ejecutar(c, plan);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// POST /api/taller/cubiertas/:id/balanceos — un balanceo, al km del camión donde está (o sin km si está en el stock).
taller.post("/cubiertas/:id/balanceos", requireRole(...PUEDEN), async (c) => {
  const id = Number(c.req.param("id"));
  const b = (await cuerpo(c)) ?? {};
  try {
    const ctx = await repo.estadoParaPlanear(c.env.DB);
    const { estado } = ctx;
    const cubierta = Number.isInteger(id) ? estado.cubierta(id) : undefined;
    if (!cubierta) throw new ErrorDePlan(404, "La cubierta no existe.");
    if (cubierta.estado === ESTADO_CUBIERTA.baja) throw new ErrorDePlan(409, "Esta cubierta está dada de baja.");
    if (!esFechaDeDia(b.fecha)) throw new ErrorDePlan(400, "La fecha tiene que ser un día válido (AAAA-MM-DD).");
    const km = cubierta.estado === ESTADO_CUBIERTA.enUso ? kmDe(b, ctx, id) : null;
    if (km != null && km < 0) throw new ErrorDePlan(400, "El km tiene que ser un número, cero o más.");
    await repo.registrarBalanceo(c.env.DB, id, b.fecha, km);
    return ok(c, { id }, 201);
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// PATCH /api/taller/cubiertas/:id — los datos de una cubierta (código, modelo, observaciones, compra), con la versión vista.
taller.patch("/cubiertas/:id", requireRole(...PUEDEN), async (c) => {
  const id = Number(c.req.param("id"));
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const { estado } = await repo.estadoParaPlanear(c.env.DB);
    const actual = Number.isInteger(id) ? estado.cubierta(id) : undefined;
    if (!actual) throw new ErrorDePlan(404, "La cubierta no existe.");
    const version = numero(b.version);
    if (version == null) throw new ErrorDePlan(400, "Falta la versión que viste de la cubierta.");
    if (version !== actual.version) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
    const modelo_id = b.modelo_id == null ? actual.modelo_id : numero(b.modelo_id);
    if (modelo_id == null || !(await repo.getModelo(c.env.DB, modelo_id))) throw new ErrorDePlan(400, "El modelo no existe.");
    const codigo = "codigo" in b ? normalizarCodigo(b.codigo) : actual.codigo;
    const [ocupado] = codigo ? await repo.codigosQueYaExisten(c.env.DB, [codigo], id) : [];
    if (ocupado) throw new ErrorDePlan(409, `Ya hay una cubierta con el código ${ocupado}.`);
    if (b.estado != null && !(estaEnStock(actual.estado) && (b.estado === "stock_nueva" || b.estado === "stock_usada"))) {
      throw new ErrorDePlan(400, "Sólo las del stock pueden pasar de nueva a usada.");
    }
    if (b.comprada_el != null && b.comprada_el !== "" && !esFechaDeDia(b.comprada_el)) throw new ErrorDePlan(400, "La fecha de compra tiene que ser un día válido.");
    await repo.editarCubierta(c.env.DB, id, version, {
      codigo,
      modelo_id,
      obs: typeof b.obs === "string" ? b.obs.trim() : actual.obs,
      proveedor: "proveedor" in b ? (typeof b.proveedor === "string" && b.proveedor.trim() ? b.proveedor.trim() : null) : actual.proveedor,
      comprada_el: "comprada_el" in b ? (b.comprada_el || null) : actual.comprada_el,
      precio_usd: "precio_usd" in b && puedeEditarPrecios(rolDe(c)) ? precioValido(b.precio_usd) : (actual.precio_usd ?? null),
      km_previos: "km_previos" in b ? kmPreviosValido(b.km_previos) : (actual.km_previos ?? 0),
      estado: b.estado,
    });
    return ok(c, { id });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// DELETE /api/taller/cubiertas/:id?version=N — saca del stock una cubierta que nunca se usó (si tuvo recorrido, se da de baja).
taller.delete("/cubiertas/:id", requireRole(...PUEDEN), async (c) => {
  const id = Number(c.req.param("id"));
  try {
    const [una] = Number.isInteger(id) ? await repo.listarCubiertas(c.env.DB, { id }) : [];
    if (!una) throw new ErrorDePlan(404, "La cubierta no existe.");
    const version = Number(c.req.query("version"));
    if (!Number.isInteger(version)) throw new ErrorDePlan(400, "Falta la versión que viste de la cubierta.");
    if (version !== una.version) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
    if (!estaEnStock(una.estado)) throw new ErrorDePlan(409, "Sólo se saca del stock una cubierta que no está colocada ni dada de baja.");
    if (una.tramos.some((t) => t.truck_id != null) || una.balanceos.length > 0) {
      throw new ErrorDePlan(409, "Esta cubierta ya tuvo recorrido: si no sirve más, dala de baja y queda su historia.");
    }
    await repo.eliminarCubiertaDeStock(c.env.DB, id, version);
    return ok(c, { deleted: true });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// PATCH /api/taller/cubiertas/:id/tramos/:tramoId — corrige la fecha y el km de un tramo del recorrido, con la versión vista de la cubierta.
taller.patch("/cubiertas/:id/tramos/:tramoId", requireRole(...PUEDEN), async (c) => {
  const id = Number(c.req.param("id"));
  const tramoId = Number(c.req.param("tramoId"));
  const b = await cuerpo(c);
  if (!b) return fail(c, "El pedido vino mal armado.", 400);
  try {
    const [una] = Number.isInteger(id) ? await repo.listarCubiertas(c.env.DB, { id }) : [];
    if (!una) throw new ErrorDePlan(404, "La cubierta no existe.");
    const version = numero(b.version);
    if (version == null) throw new ErrorDePlan(400, "Falta la versión que viste de la cubierta.");
    if (version !== una.version) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
    const tramo = una.tramos.find((t) => t.id === tramoId);
    const ajenos = tramo?.truck_id != null && tramo.posicion != null ? await repo.tramosDeLaPosicion(c.env.DB, tramo.truck_id, tramo.posicion, id) : [];
    const { camiones } = await repo.estadoParaPlanear(c.env.DB);
    const odometro = tramo?.truck_id != null ? (camiones.get(tramo.truck_id)?.odometer_km ?? undefined) : undefined;
    const r = planearCorreccionDeTramo(una, una.tramos, tramoId, { desde: b.desde, km_desde: b.km_desde, hasta: b.hasta, km_hasta: b.km_hasta }, ajenos, odometro);
    await repo.corregirTramo(c.env.DB, id, version, tramoId, r);
    return ok(c, { id, avisos: r.avisos });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

// DELETE /api/taller/cubiertas/:id/carga?version=N — deshace una carga sin más historia que su puesta: la borra, o la devuelve al stock.
taller.delete("/cubiertas/:id/carga", requireRole(...PUEDEN), async (c) => {
  const id = Number(c.req.param("id"));
  try {
    const [una] = Number.isInteger(id) ? await repo.listarCubiertas(c.env.DB, { id }) : [];
    if (!una) throw new ErrorDePlan(404, "La cubierta no existe.");
    const version = Number(c.req.query("version"));
    if (!Number.isInteger(version)) throw new ErrorDePlan(400, "Falta la versión que viste de la cubierta.");
    if (version !== una.version) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
    const que = planearDeshacerCarga(una, una.tramos, una.balanceos);
    await repo.deshacerCarga(c.env.DB, id, version, que);
    return ok(c, { deleted: true, que: que.que });
  } catch (e) {
    return respuestaDeError(c, e);
  }
});

export default taller;
