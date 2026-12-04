import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Los services, los insumos y los mecánicos del Taller contra una D1 de verdad con TODAS las migraciones: el batch, el candado
 * de la versión y las cuentas de stock son lo que se prueba, y con un fake pasarían igual aunque estuvieran mal escritos.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";

async function insertarCamion(plate: string, km: number) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'TRACTOR DOBLE EJE', 0, ?, 0, 'disponible', 'camion')")
    .bind(plate, km)
    .run();
  return r.meta.last_row_id as number;
}
async function insertarUsuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await insertarCamion("SRV 0001", 200_000);
  ids.t2 = await insertarCamion("SRV 0002", 90_000);
  ids.admin = await insertarUsuario("a@srv.test", "admin");
  ids.encargado = await insertarUsuario("e@srv.test", "encargado");
  ids.mecanico = await insertarUsuario("m@srv.test", "mecanico");
  ids.lector = await insertarUsuario("l@srv.test", "lector");
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const insumos = async () => (await api("GET", "/taller/insumos", "mecanico")).body.data as any[];
const existencia = async (id: number) => (await insumos()).find((i) => i.id === id).existencia as number;
const nuevoInsumo = async (b: object) => (await api("POST", "/taller/insumos", "mecanico", b)).body.data;

// Los modelos que se usan en todos los tests de abajo (se crean una vez, en orden).
const m: Record<string, number> = {};

describe("los mecánicos", () => {
  it("el mecánico los lista y agrega; un nombre repetido (sin distinguir mayúsculas) es 409", async () => {
    const r = await api("POST", "/taller/mecanicos", "mecanico", { nombre: "Nelson" });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ nombre: "Nelson", activo: 1 });
    expect((await api("POST", "/taller/mecanicos", "encargado", { nombre: "nelson" })).status).toBe(409);
    expect((await api("POST", "/taller/mecanicos", "admin", { nombre: "  " })).status).toBe(400);
    m.nelson = r.body.data.id;
    const lista = (await api("GET", "/taller/mecanicos", "admin")).body.data;
    expect(lista.map((x: any) => x.nombre)).toContain("Nelson");
  });

  it("se da de baja (no se borra) y se puede volver a dar de alta; uno que no existe es 404", async () => {
    const baja = await api("PATCH", `/taller/mecanicos/${m.nelson}`, "mecanico", { activo: false });
    expect(baja.body.data.activo).toBe(0);
    expect((await api("PATCH", `/taller/mecanicos/${m.nelson}`, "mecanico", { activo: true })).body.data.activo).toBe(1);
    expect((await api("PATCH", "/taller/mecanicos/9999", "mecanico", { activo: false })).status).toBe(404);
  });

  it("el lector mira la lista (200) pero no escribe (403)", async () => {
    expect((await api("GET", "/taller/mecanicos", "lector")).status).toBe(200);
    expect((await api("POST", "/taller/mecanicos", "lector", { nombre: "X" })).status).toBe(403);
  });
});

describe("los insumos y su stock", () => {
  it("se cargan modelos de filtro (varios del mismo tipo) y de aceite; la unidad sale del tipo", async () => {
    m.aceiteA = (await nuevoInsumo({ tipo: "aceite_motor", marca: "Mann", modelo: "W 962" })).id;
    m.aceiteB = (await nuevoInsumo({ tipo: "aceite_motor", marca: "Fleetguard", modelo: "LF3000" })).id;
    m.cabina = (await nuevoInsumo({ tipo: "cabina", marca: "Mann", modelo: "CU 2442" })).id;
    m.motor = (await nuevoInsumo({ tipo: "motor", marca: "Shell", modelo: "Rimula 15W40" })).id;
    const lista = await insumos();
    expect(lista.find((i) => i.id === m.aceiteA)).toMatchObject({ clase: "filtro", tipo: "aceite_motor", unidad: "u", existencia: 0, activo: true });
    expect(lista.find((i) => i.id === m.motor)).toMatchObject({ clase: "aceite", unidad: "L" });
  });

  it("un tipo que no existe o sin modelo es 400", async () => {
    expect((await api("POST", "/taller/insumos", "mecanico", { tipo: "grasa", modelo: "X" })).status).toBe(400);
    expect((await api("POST", "/taller/insumos", "mecanico", { tipo: "cabina", modelo: " " })).status).toBe(400);
  });

  it("una compra suma; un ajuste puede restar y pide el motivo; la existencia es la suma", async () => {
    expect((await api("POST", `/taller/insumos/${m.aceiteA}/movimientos`, "mecanico", { tipo: "compra", cantidad: 10, fecha: "2026-12-01" })).status).toBe(201);
    expect(await existencia(m.aceiteA)).toBe(10);
    expect((await api("POST", `/taller/insumos/${m.aceiteA}/movimientos`, "mecanico", { tipo: "ajuste", cantidad: -1 })).status).toBe(400);
    await api("POST", `/taller/insumos/${m.aceiteA}/movimientos`, "mecanico", { tipo: "ajuste", cantidad: -2, obs: "conteo del depósito" });
    expect(await existencia(m.aceiteA)).toBe(8);
    const mov = (await api("GET", `/taller/insumos/${m.aceiteA}/movimientos`, "mecanico")).body.data;
    expect(mov.map((x: any) => x.cantidad).sort()).toEqual([-2, 10]);
  });

  it("una compra de cero, negativa o de un insumo que no existe se rechaza", async () => {
    expect((await api("POST", `/taller/insumos/${m.aceiteA}/movimientos`, "mecanico", { tipo: "compra", cantidad: 0 })).status).toBe(400);
    expect((await api("POST", `/taller/insumos/${m.aceiteA}/movimientos`, "mecanico", { tipo: "compra", cantidad: -5 })).status).toBe(400);
    expect((await api("POST", "/taller/insumos/9999/movimientos", "mecanico", { tipo: "compra", cantidad: 1 })).status).toBe(404);
  });

  it("se edita (marca, modelo) y se da de baja", async () => {
    const r = await api("PATCH", `/taller/insumos/${m.aceiteB}`, "mecanico", { modelo: "LF 3000", activo: false });
    expect(r.body.data).toMatchObject({ modelo: "LF 3000", activo: false });
    await api("PATCH", `/taller/insumos/${m.aceiteB}`, "mecanico", { activo: true });
  });
});

describe("qué insumo usa cada camión", () => {
  it("se asigna por tipo, se cambia y se deja sin asignar (null)", async () => {
    const r = await api("PUT", `/taller/camiones/${ids.t1}/insumos`, "mecanico", { asignaciones: [{ tipo: "aceite_motor", insumo_id: m.aceiteA }] });
    expect(r.body.data).toEqual([{ truck_id: ids.t1, tipo: "aceite_motor", insumo_id: m.aceiteA }]);
    await api("PUT", `/taller/camiones/${ids.t1}/insumos`, "mecanico", { asignaciones: [{ tipo: "aceite_motor", insumo_id: m.aceiteB }] });
    expect((await api("GET", `/taller/camiones/${ids.t1}/insumos`, "mecanico")).body.data[0].insumo_id).toBe(m.aceiteB);
    await api("PUT", `/taller/camiones/${ids.t1}/insumos`, "mecanico", { asignaciones: [{ tipo: "aceite_motor", insumo_id: m.aceiteA }] });
    const sin = await api("PUT", `/taller/camiones/${ids.t2}/insumos`, "mecanico", { asignaciones: [{ tipo: "aceite_motor", insumo_id: null }] });
    expect(sin.body.data).toEqual([]);
  });

  it("un insumo de otro tipo, uno que no existe o un camión que no existe se rechazan sin guardar nada", async () => {
    const mal = await api("PUT", `/taller/camiones/${ids.t1}/insumos`, "mecanico", {
      asignaciones: [{ tipo: "cabina", insumo_id: m.cabina }, { tipo: "aceite_motor", insumo_id: m.cabina }],
    });
    expect(mal.status).toBe(400);
    expect((await api("GET", `/taller/camiones/${ids.t1}/insumos`, "mecanico")).body.data).toHaveLength(1);
    expect((await api("PUT", `/taller/camiones/${ids.t1}/insumos`, "mecanico", { asignaciones: [{ tipo: "cabina", insumo_id: 9999 }] })).status).toBe(400);
    expect((await api("PUT", "/taller/camiones/9999/insumos", "mecanico", { asignaciones: [] })).status).toBe(404);
  });
});

const FILTRO = (insumo_id: number, extra: object = {}) => ({ seccion: "Filtros", pieza: "Filtro de aceite de motor", accion: "nuevo", insumo_id, ...extra });
const CABINA = (insumo_id: number) => ({ seccion: "Filtros", pieza: "Filtro de cabina", accion: "nuevo", insumo_id, fuera_del_tipo: true });
const crear = (rol: Rol, b: object) => api("POST", "/taller/services", rol, b);

describe("crear un service", () => {
  it("con fecha y km escritos a mano y un ítem suelto: guarda los que se escribieron y descuenta el filtro asignado y el de cabina", async () => {
    await api("POST", `/taller/insumos/${m.cabina}/movimientos`, "mecanico", { tipo: "compra", cantidad: 5 });
    const antesAceite = await existencia(m.aceiteA);
    const r = await crear("mecanico", {
      truck_id: ids.t1,
      fecha: "2026-11-20",
      km: 197_800,
      tipos: ["A"],
      mecanico_id: m.nelson,
      chofer_texto: "Juan",
      items: [FILTRO(m.aceiteA), CABINA(m.cabina)],
    });
    expect(r.status).toBe(201);
    m.s1 = r.body.data.id;
    expect(r.body.data.avisos).toEqual([]);
    expect(await existencia(m.aceiteA)).toBe(antesAceite - 1);
    expect(await existencia(m.cabina)).toBe(4);

    const s = (await api("GET", `/taller/services/${m.s1}`, "mecanico")).body.data;
    expect(s).toMatchObject({ truck_id: ids.t1, fecha: "2026-11-20", km: 197_800, tipos: "A", mecanico: "Nelson", chofer: "Juan", version: 1, es_carga_inicial: 0 });
    expect(s.items.map((i: any) => [i.pieza, i.fuera_del_tipo, i.cantidad])).toEqual([
      ["Filtro de aceite de motor", 0, 1],
      ["Filtro de cabina", 1, 1],
    ]);
    const mov = (await api("GET", `/taller/insumos/${m.cabina}/movimientos`, "mecanico")).body.data;
    expect(mov.find((x: any) => x.service_id === m.s1)).toMatchObject({ cantidad: -1, truck_id: ids.t1, fecha: "2026-11-20" });
  });

  it("un km menor que el del último service avisa y guarda igual", async () => {
    const r = await crear("mecanico", { truck_id: ids.t1, fecha: "2026-11-25", km: 197_000, tipos: ["D"] });
    expect(r.status).toBe(201);
    expect(r.body.data.avisos[0]).toMatch(/menor que el del último service/);
    expect((await api("GET", `/taller/services/${r.body.data.id}`, "mecanico")).body.data.km).toBe(197_000);
  });

  it("sin tipo y sin ítems, un camión que no existe o un dato mal: error y no queda nada", async () => {
    const antes = (await api("GET", "/taller/services", "admin")).body.data.length;
    expect((await crear("mecanico", { truck_id: ids.t1, fecha: "2026-11-25", km: 1, tipos: [] })).status).toBe(400);
    expect((await crear("mecanico", { truck_id: 9999, fecha: "2026-11-25", km: 1, tipos: ["A"] })).status).toBe(404);
    expect((await crear("mecanico", { truck_id: ids.t1, fecha: "mañana", km: 1, tipos: ["A"] })).status).toBe(400);
    expect((await crear("mecanico", { truck_id: ids.t1, fecha: "2026-11-25", km: 1, tipos: ["A"], items: [FILTRO(9999)] })).status).toBe(400);
    expect((await crear("mecanico", { truck_id: ids.t1, fecha: "2026-11-25", km: 1, tipos: ["A"], mecanico_id: 9999 })).status).toBe(400);
    expect((await api("GET", "/taller/services", "admin")).body.data.length).toBe(antes);
  });

  it("el aceite pide los litros y descuenta esa cantidad (con coma)", async () => {
    await api("POST", `/taller/insumos/${m.motor}/movimientos`, "mecanico", { tipo: "compra", cantidad: 200 });
    const item = { seccion: "Líquidos", pieza: "Aceite de motor", accion: "nuevo", insumo_id: m.motor };
    expect((await crear("mecanico", { truck_id: ids.t2, fecha: "2026-11-01", km: 80_000, tipos: ["A"], items: [item] })).status).toBe(400);
    expect((await crear("mecanico", { truck_id: ids.t2, fecha: "2026-11-01", km: 80_000, tipos: ["A"], items: [{ ...item, cantidad: "38,5" }] })).status).toBe(201);
    expect(await existencia(m.motor)).toBe(161.5);
  });

  it("una carga inicial (el último service de un camión con fecha y km viejos) NO descuenta stock", async () => {
    const antes = await existencia(m.aceiteA);
    const r = await crear("mecanico", { truck_id: ids.t2, fecha: "2026-08-01", km: 66_000, tipos: ["B"], es_carga_inicial: true, items: [FILTRO(m.aceiteA)] });
    expect(r.status).toBe(201);
    expect(await existencia(m.aceiteA)).toBe(antes);
    expect((await api("GET", `/taller/services/${r.body.data.id}`, "mecanico")).body.data.es_carga_inicial).toBe(1);
  });

  it("dos services que gastan el último filtro: pasan los dos y el stock queda negativo (está permitido)", async () => {
    const f = await nuevoInsumo({ tipo: "caja", modelo: "Último" });
    await api("POST", `/taller/insumos/${f.id}/movimientos`, "mecanico", { tipo: "compra", cantidad: 1 });
    const item = { seccion: "Filtros", pieza: "Filtro de caja", accion: "nuevo", insumo_id: f.id };
    const [a, b] = await Promise.all([
      crear("mecanico", { truck_id: ids.t1, fecha: "2026-11-26", km: 198_000, tipos: [], items: [item] }),
      crear("encargado", { truck_id: ids.t2, fecha: "2026-11-26", km: 81_000, tipos: [], items: [item] }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(await existencia(f.id)).toBe(-1);
  });

  it("un arreglo suelto (sin tipo) se guarda con sus ítems", async () => {
    const r = await crear("mecanico", { truck_id: ids.t1, fecha: "2026-11-27", km: 198_100, tipos: [], items: [{ seccion: "Motor", pieza: "Alternador", accion: "reparado", obs: "Carbones" }] });
    expect(r.status).toBe(201);
    expect((await api("GET", `/taller/services/${r.body.data.id}`, "mecanico")).body.data).toMatchObject({ tipos: "", items: [expect.objectContaining({ pieza: "Alternador" })] });
  });

  it("más de 8 ítems con insumo entran (las sentencias van por tandas)", async () => {
    const f = await nuevoInsumo({ tipo: "aps", modelo: "Muchos" });
    const items = Array.from({ length: 20 }, () => ({ seccion: "Filtros", pieza: "Filtro APS", accion: "nuevo", insumo_id: f.id }));
    const r = await crear("mecanico", { truck_id: ids.t2, fecha: "2026-11-28", km: 82_000, tipos: [], items });
    expect(r.status).toBe(201);
    expect((await api("GET", `/taller/services/${r.body.data.id}`, "mecanico")).body.data.items).toHaveLength(20);
    expect(await existencia(f.id)).toBe(-20);
  });
});

describe("leer los services", () => {
  it("por camión, el más reciente primero (por fecha), cada uno con sus ítems", async () => {
    const lista = (await api("GET", `/taller/services?truck_id=${ids.t1}`, "encargado")).body.data as any[];
    expect(lista.every((s) => s.truck_id === ids.t1)).toBe(true);
    const fechas = lista.map((s) => s.fecha);
    expect(fechas).toEqual([...fechas].sort().reverse());
    expect(lista.find((s) => s.id === m.s1).items).toHaveLength(2);
  });

  it("un camión mal escrito es 400; un service que no existe es 404", async () => {
    expect((await api("GET", "/taller/services?truck_id=abc", "admin")).status).toBe(400);
    expect((await api("GET", "/taller/services/9999", "admin")).status).toBe(404);
  });
});

describe("editar y borrar un service", () => {
  it("editar cambia datos e ítems, sube la versión, devuelve al stock lo viejo y descuenta lo nuevo", async () => {
    const aceiteAntes = await existencia(m.aceiteA);
    const cabinaAntes = await existencia(m.cabina);
    const r = await api("PATCH", `/taller/services/${m.s1}`, "mecanico", {
      version: 1,
      truck_id: ids.t1,
      fecha: "2026-11-21",
      km: 197_900,
      tipos: ["A", "D"],
      mecanico_texto: "Otro mecánico",
      items: [FILTRO(m.aceiteB)],
    });
    expect(r.status).toBe(200);
    const s = (await api("GET", `/taller/services/${m.s1}`, "mecanico")).body.data;
    expect(s).toMatchObject({ fecha: "2026-11-21", km: 197_900, tipos: "A,D", mecanico: "Otro mecánico", version: 2 });
    expect(s.items).toHaveLength(1);
    expect(await existencia(m.aceiteA)).toBe(aceiteAntes + 1);
    expect(await existencia(m.cabina)).toBe(cabinaAntes + 1);
    expect(await existencia(m.aceiteB)).toBe(-1);
  });

  it("dos ediciones del mismo service con la misma versión: pasa una y la otra es 409, sin dejar nada a medias", async () => {
    const s = (await api("GET", `/taller/services/${m.s1}`, "mecanico")).body.data;
    const edicion = (km: number) => api("PATCH", `/taller/services/${m.s1}`, "mecanico", { version: s.version, truck_id: ids.t1, fecha: "2026-11-21", km, tipos: ["A"], items: [] });
    const [a, b] = await Promise.all([edicion(197_001), edicion(197_002)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const despues = (await api("GET", `/taller/services/${m.s1}`, "mecanico")).body.data;
    expect(despues.version).toBe(s.version + 1);
    expect([197_001, 197_002]).toContain(despues.km);
  });

  it("editar con una versión vieja es 409 con el mensaje de recargar", async () => {
    const r = await api("PATCH", `/taller/services/${m.s1}`, "mecanico", { version: 1, truck_id: ids.t1, fecha: "2026-11-21", km: 1, tipos: ["A"] });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/recargá/);
    expect((await api("PATCH", `/taller/services/${m.s1}`, "mecanico", { truck_id: ids.t1, fecha: "2026-11-21", km: 1, tipos: ["A"] })).status).toBe(400);
  });

  it("borrar devuelve los insumos al stock en el mismo batch, y con una versión vieja es 409 sin borrar nada", async () => {
    const r0 = await crear("mecanico", { truck_id: ids.t2, fecha: "2026-11-29", km: 83_000, tipos: ["A"], items: [FILTRO(m.aceiteA)] });
    const id = r0.body.data.id;
    const gastado = await existencia(m.aceiteA);
    expect((await api("DELETE", `/taller/services/${id}?version=7`, "mecanico")).status).toBe(409);
    expect(await existencia(m.aceiteA)).toBe(gastado);
    expect((await api("DELETE", `/taller/services/${id}?version=1`, "mecanico")).status).toBe(200);
    expect(await existencia(m.aceiteA)).toBe(gastado + 1);
    expect((await api("GET", `/taller/services/${id}`, "mecanico")).status).toBe(404);
    const huérfanos = await base.db.prepare("SELECT COUNT(*) AS n FROM taller_service_items WHERE service_id = ?").bind(id).first<{ n: number }>();
    expect(huérfanos?.n).toBe(0);
  });
});

describe("quién puede qué", () => {
  it("admin, encargado y mecánico escriben; el lector mira los services y los insumos pero no escribe nada (4/12)", async () => {
    expect((await api("GET", "/taller/services", "lector")).status).toBe(200);
    expect((await api("GET", "/taller/insumos", "lector")).status).toBe(200);
    const rutas: [string, string, object?][] = [
      ["POST", "/taller/services", { truck_id: ids.t1, fecha: "2026-11-30", km: 1, tipos: ["D"] }],
      ["POST", "/taller/insumos", { tipo: "cabina", modelo: "X" }],
      ["PUT", `/taller/camiones/${ids.t1}/insumos`, { asignaciones: [] }],
    ];
    for (const [metodo, url, cuerpo] of rutas) {
      expect((await api(metodo, url, "lector", cuerpo)).status, `${metodo} ${url} lector`).toBe(403);
    }
    for (const rol of ["admin", "encargado", "mecanico"] as const) {
      expect((await api("GET", "/taller/services", rol)).status, `GET services ${rol}`).toBe(200);
      expect((await api("POST", "/taller/services", rol, { truck_id: ids.t1, fecha: "2026-11-30", km: 1, tipos: ["D"] })).status, `POST services ${rol}`).toBe(201);
    }
  });
});

describe("el intervalo de service de cada camión", () => {
  it("la oficina lo cambia camión por camión y lo vuelve a dejar en el de su tipo (null)", async () => {
    const r = await api("PUT", `/trucks/${ids.t1}/intervalo-service`, "encargado", { intervalo_service_km: 18_000 });
    expect(r.status).toBe(200);
    expect(r.body.data.intervalo_service_km).toBe(18_000);
    expect((await api("PUT", `/trucks/${ids.t1}/intervalo-service`, "admin", { intervalo_service_km: null })).body.data.intervalo_service_km).toBeNull();
  });

  it("un valor que no es un número razonable es 400, un camión que no existe 404, y el mecánico y el lector no lo cambian", async () => {
    for (const malo of [500, 300_000, 25_000.5, "25000", true]) {
      expect((await api("PUT", `/trucks/${ids.t1}/intervalo-service`, "admin", { intervalo_service_km: malo })).status, String(malo)).toBe(400);
    }
    expect((await api("PUT", "/trucks/9999/intervalo-service", "admin", { intervalo_service_km: 20_000 })).status).toBe(404);
    expect((await api("PUT", `/trucks/${ids.t1}/intervalo-service`, "mecanico", { intervalo_service_km: 20_000 })).status).toBe(403);
    expect((await api("PUT", `/trucks/${ids.t1}/intervalo-service`, "lector", { intervalo_service_km: 20_000 })).status).toBe(403);
  });
});
