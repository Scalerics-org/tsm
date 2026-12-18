import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";
import { PIEZA } from "../shared/taller/tipos-de-service";

/**
 * El precio de filtros y aceites contra una D1 de verdad: el último precio del modelo, el precio que queda guardado en cada salida
 * de stock (no cambia si el precio sube después), el costo de cada service, y quién ve y quién escribe los precios.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
type Rol = "mecanico" | "lector" | "encargado" | "admin";
const ids: Record<Rol, number> & { camion: number } = { mecanico: 0, lector: 0, encargado: 0, admin: 0, camion: 0 };

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
const usuario = async (email: string, role: string) => (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;

let n = 0;
/** Un modelo de insumo creado por la API (con el rol dado), con su precio si se manda. */
async function insumo(tipo: string, precio?: unknown, rol: Rol = "mecanico") {
  n += 1;
  const r = await api("POST", "/taller/insumos", rol, { tipo, modelo: `Modelo ${n}`, ...(precio === undefined ? {} : { precio_usd: precio }) });
  expect(r.status).toBe(201);
  return r.body.data as { id: number; precio_usd?: number | null };
}
const comprar = (id: number, cantidad: number, precio?: unknown, rol: Rol = "mecanico") =>
  api("POST", `/taller/insumos/${id}/movimientos`, rol, { tipo: "compra", cantidad, fecha: "2026-12-01", ...(precio === undefined ? {} : { precio_usd: precio }) });

const service = (items: unknown[], fecha = "2026-12-10", extra: Record<string, unknown> = {}) => ({ truck_id: ids.camion, fecha, km: 150_000, tipos: ["A"], items, ...extra });
const filtroAceite = (insumo_id: number, cantidad = 1) => ({ seccion: "Motor", pieza: PIEZA.filtroAceite, accion: "nuevo", insumo_id, cantidad });
const filtroAire = (insumo_id: number, cantidad = 1) => ({ seccion: "Motor", pieza: PIEZA.filtroAireExterior, accion: "nuevo", insumo_id, cantidad });
const aceiteMotor = (insumo_id: number, cantidad: number) => ({ seccion: "Motor", pieza: PIEZA.aceiteMotor, accion: "nuevo", insumo_id, cantidad });

const costoDe = async (idService: number, rol: Rol = "mecanico") => (await api("GET", `/taller/services/${idService}`, rol)).body.data?.costo;

beforeAll(async () => {
  base = await baseReal();
  for (const rol of ["mecanico", "lector", "encargado", "admin"] as Rol[]) ids[rol] = await usuario(`${rol}@precio.test`, rol);
  ids.camion = (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('GTP 7000', '', '', 0, 'CAMION TRACTOR', 0, 200000, 0, 'disponible', 'camion')").run()).meta.last_row_id as number;
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("el precio de cada modelo y de cada compra", () => {
  it("se carga al crear el modelo y se corrige después; acepta coma decimal y vacío (sin precio)", async () => {
    const f = await insumo("aceite_motor", "12,50");
    expect(f.precio_usd).toBe(12.5);
    const r = await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: 14 });
    expect(r.body.data.precio_usd).toBe(14);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: "" })).body.data.precio_usd).toBeNull();
    // Un cambio que no habla del precio no lo toca.
    await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: 9 });
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { marca: "Mann" })).body.data.precio_usd).toBe(9);
  });

  it("un precio que no es un número de dólares da 400 y no guarda nada", async () => {
    const f = await insumo("aceite_motor", 5);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: "caro" })).status).toBe(400);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: -3 })).status).toBe(400);
    expect((await api("POST", "/taller/insumos", "mecanico", { tipo: "aceite_motor", modelo: "X", precio_usd: "abc" })).status).toBe(400);
    expect((await api("GET", "/taller/insumos", "mecanico")).body.data.find((i: any) => i.id === f.id).precio_usd).toBe(5);
  });

  it("una compra con precio lo guarda en el movimiento y actualiza el último precio del modelo; una sin precio no lo toca", async () => {
    const f = await insumo("aceite_motor", 10);
    expect((await comprar(f.id, 20, "11,5")).status).toBe(201);
    const modelo = (await api("GET", "/taller/insumos", "mecanico")).body.data.find((i: any) => i.id === f.id);
    expect(modelo.precio_usd).toBe(11.5);
    const movs = (await api("GET", `/taller/insumos/${f.id}/movimientos`, "mecanico")).body.data;
    expect(movs[0]).toMatchObject({ cantidad: 20, precio_usd: 11.5 });
    await comprar(f.id, 5);
    expect((await api("GET", "/taller/insumos", "mecanico")).body.data.find((i: any) => i.id === f.id).precio_usd).toBe(11.5);
  });

  it("un ajuste del conteo no lleva precio aunque lo manden", async () => {
    const f = await insumo("aceite_motor", 10);
    const r = await api("POST", `/taller/insumos/${f.id}/movimientos`, "mecanico", { tipo: "ajuste", cantidad: -2, obs: "conteo", precio_usd: 99 });
    expect(r.status).toBe(201);
    expect(r.body.data.precio_usd).toBe(10);
  });
});

describe("el precio que queda guardado en la salida por un service", () => {
  it("no cambia cuando cambia el último precio: el service viejo sigue costando lo mismo y el nuevo usa el de hoy", async () => {
    const f = await insumo("aceite_motor", 10);
    await comprar(f.id, 10);
    const a = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id, 2)], "2026-12-05"));
    expect(a.status).toBe(201);
    expect(await costoDe(a.body.data.id)).toMatchObject({ usd: 20, faltan: [], usos: 1 });

    await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: 15 });
    expect(await costoDe(a.body.data.id)).toMatchObject({ usd: 20 });

    const b = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id, 2)], "2026-12-08"));
    expect(await costoDe(b.body.data.id)).toMatchObject({ usd: 30 });
    expect(await costoDe(a.body.data.id)).toMatchObject({ usd: 20 });
  });

  it("el precio se copia en el mismo batch que el service: el movimiento queda con el precio de ese momento", async () => {
    const f = await insumo("aceite_motor", 7);
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id)]));
    const mov = await base.db.prepare("SELECT cantidad, precio_usd, service_id FROM insumo_movimientos WHERE insumo_id = ? AND service_id IS NOT NULL").bind(f.id).first<any>();
    expect(mov).toMatchObject({ cantidad: -1, precio_usd: 7, service_id: s.body.data.id });
  });

  it("editar la cantidad de un service conserva el precio con el que quedó, aunque el último haya subido", async () => {
    const f = await insumo("aceite_motor", 10);
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id, 2)]));
    await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: 50 });
    const version = (await api("GET", `/taller/services/${s.body.data.id}`, "mecanico")).body.data.version;
    const e = await api("PATCH", `/taller/services/${s.body.data.id}`, "mecanico", { ...service([filtroAceite(f.id, 3)]), version });
    expect(e.status).toBe(200);
    expect(await costoDe(s.body.data.id)).toMatchObject({ usd: 30 });
  });

  it("un service que estaba sin precio y se edita sigue sin precio, aunque después el modelo tenga uno", async () => {
    const f = await insumo("aceite_motor");
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id)]));
    await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { precio_usd: 40 });
    const version = (await api("GET", `/taller/services/${s.body.data.id}`, "mecanico")).body.data.version;
    await api("PATCH", `/taller/services/${s.body.data.id}`, "mecanico", { ...service([filtroAceite(f.id, 2)]), version });
    expect(await costoDe(s.body.data.id)).toMatchObject({ usd: null, faltan: [expect.any(String)] });
  });
});

describe("el costo de un service", () => {
  it("suma cantidad × precio de todo lo que gastó, con litros decimales", async () => {
    const filtro = await insumo("aceite_motor", 18.4);
    const aceite = await insumo("motor", 4.2);
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(filtro.id), aceiteMotor(aceite.id, 38.5)]));
    // 18,40 + 38,5 × 4,20 = 18,40 + 161,70 = 180,10
    expect(await costoDe(s.body.data.id)).toMatchObject({ usd: 180.1, faltan: [], usos: 2 });
  });

  it("si a un insumo le falta el precio: suma lo que tiene y dice cuál falta", async () => {
    const filtro = await insumo("aceite_motor", 20);
    const aire = await insumo("aire_exterior");
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(filtro.id), filtroAire(aire.id)]));
    expect(await costoDe(s.body.data.id)).toEqual({ usd: 20, faltan: [PIEZA.filtroAireExterior], usos: 2 });
  });

  it("si ninguno tiene precio: sin costo (null), nunca cero", async () => {
    const aire = await insumo("aire_exterior");
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAire(aire.id)]));
    expect(await costoDe(s.body.data.id)).toEqual({ usd: null, faltan: [PIEZA.filtroAireExterior], usos: 1 });
  });

  it("una carga inicial no descuenta stock ni tiene costo; un service sin insumos tampoco", async () => {
    const f = await insumo("aceite_motor", 10);
    const inicial = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id)], "2026-01-10", { es_carga_inicial: true }));
    expect(await costoDe(inicial.body.data.id)).toEqual({ usd: null, faltan: [], usos: 0 });
    const sinInsumos = await api("POST", "/taller/services", "mecanico", service([{ seccion: "Motor", pieza: "Correa", accion: "revisado" }], "2026-12-11"));
    expect(await costoDe(sinInsumos.body.data.id)).toEqual({ usd: null, faltan: [], usos: 0 });
  });

  it("el listado del camión trae el costo de cada service", async () => {
    const f = await insumo("aceite_motor", 6);
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id, 2)], "2026-12-12"));
    const lista = (await api("GET", `/taller/services?truck_id=${ids.camion}`, "lector")).body.data as any[];
    expect(lista.find((x) => x.id === s.body.data.id).costo).toMatchObject({ usd: 12 });
  });
});

describe("quién ve y quién escribe los precios", () => {
  it("el administrador, el mecánico y el lector ven precio y costo", async () => {
    const f = await insumo("aceite_motor", 10);
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id)], "2026-12-13"));
    for (const rol of ["admin", "mecanico", "lector"] as Rol[]) {
      expect((await api("GET", "/taller/insumos", rol)).body.data.find((i: any) => i.id === f.id).precio_usd).toBe(10);
      expect((await costoDe(s.body.data.id, rol))?.usd).toBe(10);
      expect(((await api("GET", `/taller/insumos/${f.id}/movimientos`, rol)).body.data as any[])[0]).toHaveProperty("precio_usd");
    }
  });

  it("al encargado se le sacan en el servidor: ni precio del modelo, ni de los movimientos, ni costo del service", async () => {
    const f = await insumo("aceite_motor", 10);
    await comprar(f.id, 5, 10);
    const s = await api("POST", "/taller/services", "mecanico", service([filtroAceite(f.id)], "2026-12-14"));
    const modelo = (await api("GET", "/taller/insumos", "encargado")).body.data.find((i: any) => i.id === f.id);
    expect(modelo).not.toHaveProperty("precio_usd");
    expect(((await api("GET", `/taller/insumos/${f.id}/movimientos`, "encargado")).body.data as any[]).every((m) => !("precio_usd" in m))).toBe(true);
    expect((await api("GET", `/taller/services/${s.body.data.id}`, "encargado")).body.data).not.toHaveProperty("costo");
    expect(((await api("GET", `/taller/services?truck_id=${ids.camion}`, "encargado")).body.data as any[]).every((x) => !("costo" in x))).toBe(true);
  });

  it("el encargado que manda un precio: se ignora sin error, y no pisa el que ya había", async () => {
    const creado = await api("POST", "/taller/insumos", "encargado", { tipo: "aceite_motor", modelo: "Del encargado", precio_usd: 99 });
    expect(creado.status).toBe(201);
    expect(creado.body.data).not.toHaveProperty("precio_usd");
    const f = await insumo("aceite_motor", 10);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "encargado", { precio_usd: 1 })).status).toBe(200);
    expect((await comprar(f.id, 3, 2, "encargado")).status).toBe(201);
    const real = (await api("GET", "/taller/insumos", "admin")).body.data.find((i: any) => i.id === f.id);
    expect(real.precio_usd).toBe(10);
    const nuevo = (await api("GET", "/taller/insumos", "admin")).body.data.find((i: any) => i.modelo === "Del encargado");
    expect(nuevo.precio_usd ?? null).toBeNull();
  });

  it("el lector mira y no escribe: 403 al cambiar un precio, al comprar y al crear un modelo", async () => {
    const f = await insumo("aceite_motor", 10);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "lector", { precio_usd: 1 })).status).toBe(403);
    expect((await comprar(f.id, 1, 1, "lector")).status).toBe(403);
    expect((await api("POST", "/taller/insumos", "lector", { tipo: "aceite_motor", modelo: "X", precio_usd: 1 })).status).toBe(403);
    expect((await api("GET", "/taller/insumos", "admin")).body.data.find((i: any) => i.id === f.id).precio_usd).toBe(10);
  });
});
