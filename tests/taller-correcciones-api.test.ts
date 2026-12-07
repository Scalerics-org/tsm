import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";
import { engancharConIdentidad } from "./helpers/equipo-identidad";
import { kmRecorridosDeCubierta } from "../shared/taller/cubiertas-db";
import { recorridoDeCubierta } from "../shared/taller/movimientos";
import { kmPreviosValido } from "../shared/taller/cubiertas-plan";

/**
 * Corregir lo que se cargó mal (pedido de Raúl del 5/12), contra una D1 de verdad: editar el código de una puesta, corregir fecha y
 * km de un tramo, el cruce de fechas, deshacer una carga sin historia, y el 409 si otra persona la movió.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, camion2: 0, otro: 0, admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";

async function vehiculo(plate: string, km: number) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'SEMIREMOLQUE 3 EJES', 0, ?, 0, 'disponible', 'remolque')")
    .bind(plate, km)
    .run();
  const id = r.meta.last_row_id as number;
  await engancharConIdentidad(base.db, id, km);
  return id;
}
async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.camion = await vehiculo("COR 0001", 200_000);
  ids.camion2 = await vehiculo("COR 0003", 150_000);
  ids.otro = await vehiculo("COR 0002", 90_000);
  ids.admin = await usuario("a@cor.test", "admin");
  ids.encargado = await usuario("e@cor.test", "encargado");
  ids.mecanico = await usuario("m@cor.test", "mecanico");
  ids.lector = await usuario("l@cor.test", "lector");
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

const una = async (id: number) => (await api("GET", `/taller/cubiertas/${id}`, "mecanico")).body.data;
const visto = (c: any) => ({ id: c.id, version: c.version });

/** La carga inicial: una cubierta que no estaba cargada y se pone directo en el camión. */
async function cargaInicial(truck: number, posicion: number, codigo: string, fecha = "2026-06-01", km = 100_000) {
  const r = await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: truck, posicion, fecha, km, nueva: { modelo_id: 1, codigo } });
  expect(r.status).toBe(200);
  const puestas = (await api("GET", `/taller/cubiertas?grupo=en_uso&truck_id=${truck}`, "mecanico")).body.data as any[];
  return puestas.find((c) => c.posicion === posicion);
}

describe("editar una cubierta puesta (código, modelo, observaciones)", () => {
  it("se corrige el código de la que está en el camión, con el control de código repetido por clave", async () => {
    const c = await cargaInicial(ids.camion, 1, "COR 100");
    const otra = await cargaInicial(ids.camion, 2, "COR 200");
    const mal = await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, codigo: "cor200" });
    expect(mal.status).toBe(409);
    expect(mal.body.error).toContain("COR 200");
    const bien = await api("PATCH", `/taller/cubiertas/${c.id}`, "encargado", { version: c.version, codigo: "COR 101", obs: "se cargó con otro número" });
    expect(bien.status).toBe(200);
    const despues = await una(c.id);
    expect(despues).toMatchObject({ codigo: "COR 101", obs: "se cargó con otro número", estado: "en_uso", truck_id: ids.camion, posicion: 1 });
    expect(despues.version).toBe(c.version + 1);
    expect(otra.codigo).toBe("COR 200");
  });
});

describe("corregir la fecha y el km de un tramo", () => {
  it("el tramo abierto: cambia la fecha y el km de colocación, y la cubierta los copia", async () => {
    const c = await cargaInicial(ids.camion, 3, "COR 300", "2026-06-01", 100_000);
    const tramo = c.tramos[0];
    const r = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${tramo.id}`, "mecanico", { version: c.version, desde: "2026-05-20", km_desde: 95_000 });
    expect(r.status).toBe(200);
    const d = await una(c.id);
    expect(d.tramos[0]).toMatchObject({ desde: "2026-05-20", km_desde: 95_000, hasta: null });
    expect(d).toMatchObject({ fecha_colocacion: "2026-05-20", km_inicial: 95_000, version: c.version + 1 });
    expect(d.km_recorridos).toBe(200_000 - 95_000);
  });

  it("el tramo cerrado: se corrigen las cuatro cosas, y no puede quedar con km hasta menor que km desde", async () => {
    const c = await cargaInicial(ids.camion, 4, "COR 400", "2026-03-01", 50_000);
    const sale = await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: visto(c), fecha: "2026-04-01", km: 60_000 });
    expect(sale.status).toBe(200);
    const salida = await una(c.id);
    const cerrado = salida.tramos.find((t: any) => t.truck_id != null);
    const malo = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${cerrado.id}`, "mecanico", { version: salida.version, desde: "2026-03-01", km_desde: 70_000, hasta: "2026-04-01", km_hasta: 60_000 });
    expect(malo.status).toBe(400);
    expect(malo.body.error).toContain("km de salida");
    const fechas = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${cerrado.id}`, "mecanico", { version: salida.version, desde: "2026-04-10", km_desde: 50_000, hasta: "2026-04-01", km_hasta: 60_000 });
    expect(fechas.status).toBe(400);
    const bien = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${cerrado.id}`, "admin", { version: salida.version, desde: "2026-02-15", km_desde: 48_000, hasta: "2026-03-31", km_hasta: 61_000 });
    expect(bien.status).toBe(200);
    const d = await una(c.id);
    expect(d.tramos.find((t: any) => t.id === cerrado.id)).toMatchObject({ desde: "2026-02-15", km_desde: 48_000, hasta: "2026-03-31", km_hasta: 61_000 });
    expect(d.km_recorridos).toBe(13_000);
    // Pasarse del día en que entró al stock se cruza con ese tramo.
    const cruza = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${cerrado.id}`, "mecanico", { version: d.version, desde: "2026-02-15", km_desde: 48_000, hasta: "2026-04-02", km_hasta: 61_000 });
    expect(cruza.status).toBe(409);
  });

  it("un tramo abierto no admite fecha de salida", async () => {
    const c = await cargaInicial(ids.camion, 5, "COR 500");
    const r = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${c.tramos[0].id}`, "mecanico", { version: c.version, desde: "2026-06-01", km_desde: 100_000, hasta: "2026-07-01", km_hasta: 110_000 });
    expect(r.status).toBe(400);
  });

  it("las fechas que se cruzan con el tramo anterior de la MISMA cubierta se rechazan y no se guarda nada", async () => {
    const c = await cargaInicial(ids.camion, 6, "COR 600", "2026-01-10", 10_000);
    const mueve = await api("POST", "/taller/cubiertas/mover", "mecanico", { cubierta: visto(c), fecha: "2026-02-10", km: 20_000, destino: { tipo: "mover", truck_id: ids.camion, posicion: 7, ocupante: null } });
    expect(mueve.status).toBe(200);
    const m = await una(c.id);
    const [primero, segundo] = m.tramos;
    const antes = JSON.stringify(m.tramos);
    // El segundo tramo (abierto) arranca el 10/02: querer que arranque el 01/02 pisa al primero, que termina el 10/02.
    const r = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${segundo.id}`, "mecanico", { version: m.version, desde: "2026-02-01", km_desde: 20_000 });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("se cruzan");
    expect(JSON.stringify((await una(c.id)).tramos)).toBe(antes);
    // Que el primero termine después de que arranca el segundo también.
    const r2 = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${primero.id}`, "mecanico", { version: m.version, desde: "2026-01-10", km_desde: 10_000, hasta: "2026-02-20", km_hasta: 20_000 });
    expect(r2.status).toBe(409);
    // Terminar el mismo día en que el otro arranca está bien.
    const ok = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${primero.id}`, "mecanico", { version: m.version, desde: "2026-01-05", km_desde: 9_000, hasta: "2026-02-10", km_hasta: 20_000 });
    expect(ok.status).toBe(200);
  });

  it("las fechas que se cruzan con OTRA cubierta que estuvo en la misma posición se rechazan", async () => {
    const vieja = await cargaInicial(ids.otro, 1, "COR 700", "2026-01-01", 10_000);
    await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: visto(vieja), fecha: "2026-03-01", km: 30_000 });
    const nueva = await cargaInicial(ids.otro, 1, "COR 701", "2026-03-01", 30_000);
    const r = await api("PATCH", `/taller/cubiertas/${nueva.id}/tramos/${nueva.tramos[0].id}`, "mecanico", { version: nueva.version, desde: "2026-02-01", km_desde: 25_000 });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("COR 700");
  });

  it("si otra persona la movió (versión vieja) es 409 y no se guarda", async () => {
    const c = await cargaInicial(ids.camion, 8, "COR 800");
    await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, obs: "otro usuario tocó esto" });
    const r = await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${c.tramos[0].id}`, "mecanico", { version: c.version, desde: "2026-05-01", km_desde: 90_000 });
    expect(r.status).toBe(409);
    expect((await una(c.id)).tramos[0].desde).toBe("2026-06-01");
  });

  it("un tramo que no es de esa cubierta es 404", async () => {
    const a = await cargaInicial(ids.camion, 9, "COR 900");
    const b = await cargaInicial(ids.camion, 10, "COR 901");
    const r = await api("PATCH", `/taller/cubiertas/${a.id}/tramos/${b.tramos[0].id}`, "mecanico", { version: a.version, desde: "2026-05-01", km_desde: 90_000 });
    expect(r.status).toBe(404);
  });
});

describe("deshacer una carga", () => {
  const cuantas = async () => (await base.db.prepare("SELECT COUNT(*) AS n FROM cubiertas").first<{ n: number }>())!.n;

  it("una carga inicial sin historia se borra de un paso, con sus tramos", async () => {
    const c = await cargaInicial(ids.camion, 11, "COR 1100");
    const antes = await cuantas();
    const r = await api("DELETE", `/taller/cubiertas/${c.id}/carga?version=${c.version}`, "mecanico");
    expect(r.status).toBe(200);
    expect(r.body.data.que).toBe("borrar");
    expect(await cuantas()).toBe(antes - 1);
    expect((await api("GET", `/taller/cubiertas/${c.id}`, "mecanico")).status).toBe(404);
    const huerfanos = await base.db.prepare("SELECT COUNT(*) AS n FROM cubierta_tramos WHERE cubierta_id = ?").bind(c.id).first<{ n: number }>();
    expect(huerfanos!.n).toBe(0);
    // La posición queda libre: se puede volver a poner una.
    expect((await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.camion, posicion: 11, fecha: "2026-06-02", km: 100_000, nueva: { modelo_id: 1, codigo: "COR 1100" } })).status).toBe(200);
  });

  it("una puesta desde el stock se deshace: vuelve al stock con su tramo de stock abierto", async () => {
    await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-05-01", codigos: ["COR 1200"] });
    const delStock = (await api("GET", "/taller/cubiertas?grupo=stock&q=cor1200", "mecanico")).body.data[0];
    const puesta = await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.camion, posicion: 12, fecha: "2026-06-01", km: 100_000, cubierta: visto(delStock) });
    expect(puesta.status).toBe(200);
    const c = await una(delStock.id);
    const r = await api("DELETE", `/taller/cubiertas/${c.id}/carga?version=${c.version}`, "encargado");
    expect(r.status).toBe(200);
    expect(r.body.data.que).toBe("devolver");
    const d = await una(c.id);
    expect(d).toMatchObject({ estado: "stock_nueva", truck_id: null, posicion: null, fecha_colocacion: null, km_inicial: null });
    expect(d.tramos).toEqual([expect.objectContaining({ truck_id: null, desde: "2026-05-01", hasta: null, motivo: null })]);
  });

  it("una con más historia no se borra de un paso (409)", async () => {
    const c = await cargaInicial(ids.camion2, 1, "COR 1300");
    await api("POST", "/taller/cubiertas/mover", "mecanico", { cubierta: visto(c), fecha: "2026-07-01", km: 120_000, destino: { tipo: "mover", truck_id: ids.camion2, posicion: 7, ocupante: null } });
    const m = await una(c.id);
    const r = await api("DELETE", `/taller/cubiertas/${c.id}/carga?version=${m.version}`, "mecanico");
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("más historia");
    expect(await una(c.id)).toBeTruthy();
  });

  it("una ligada a un service no se borra de un paso (409)", async () => {
    const c = await cargaInicial(ids.camion2, 3, "COR 1500");
    await base.db.prepare("UPDATE cubierta_tramos SET service_abre_id = 999 WHERE cubierta_id = ?").bind(c.id).run();
    const r = await api("DELETE", `/taller/cubiertas/${c.id}/carga?version=${c.version}`, "mecanico");
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("service");
    expect(await una(c.id)).toBeTruthy();
  });

  it("con la versión vieja es 409 y no se borra; sin versión es 400; las del stock no entran", async () => {
    const c = await cargaInicial(ids.camion2, 4, "COR 1600");
    await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, obs: "cambió" });
    expect((await api("DELETE", `/taller/cubiertas/${c.id}/carga?version=${c.version}`, "mecanico")).status).toBe(409);
    expect((await api("DELETE", `/taller/cubiertas/${c.id}/carga`, "mecanico")).status).toBe(400);
    expect(await una(c.id)).toBeTruthy();
    await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-05-01", codigos: ["COR 1650"] });
    const s = (await api("GET", "/taller/cubiertas?grupo=stock&q=cor1650", "mecanico")).body.data[0];
    expect((await api("DELETE", `/taller/cubiertas/${s.id}/carga?version=${s.version}`, "mecanico")).status).toBe(409);
  });
});

describe("quién puede", () => {
  it("el lector recibe 403 en las dos rutas nuevas; admin, encargado y mecánico pueden", async () => {
    const c = await cargaInicial(ids.camion2, 5, "COR 1700");
    expect((await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${c.tramos[0].id}`, "lector", { version: c.version, desde: "2026-05-01", km_desde: 1 })).status).toBe(403);
    expect((await api("DELETE", `/taller/cubiertas/${c.id}/carga?version=${c.version}`, "lector")).status).toBe(403);
    expect(await una(c.id)).toMatchObject({ version: c.version });
    for (const rol of ["admin", "encargado", "mecanico"] as const) {
      const x = await una(c.id);
      expect((await api("PATCH", `/taller/cubiertas/${c.id}/tramos/${x.tramos[0].id}`, rol, { version: x.version, desde: "2026-06-01", km_desde: 100_000 })).status).toBe(200);
    }
  });

  it("el encargado no manda ni recibe precio en estas rutas", async () => {
    const c = await cargaInicial(ids.camion2, 6, "COR 1800");
    const r = await api("PATCH", `/taller/cubiertas/${c.id}`, "encargado", { version: c.version, precio_usd: 999 });
    expect(r.status).toBe(200);
    expect((await base.db.prepare("SELECT precio_usd AS p FROM cubiertas WHERE id = ?").bind(c.id).first<{ p: number | null }>())!.p).toBeNull();
    expect(JSON.stringify((await api("GET", `/taller/cubiertas/${c.id}`, "encargado")).body)).not.toContain("precio");
  });
});

describe("los km que ya traía una cubierta usada", () => {
  it("la cuenta pura los suma a los de los tramos, y sin ellos todo sigue igual", () => {
    const tramo = { id: 1, cubierta_id: 1, truck_id: 5, posicion: 1, desde: "2026-01-01", km_desde: 1000, hasta: null, km_hasta: null, motivo: null };
    expect(kmRecorridosDeCubierta([tramo], () => 4000)).toBe(3000);
    expect(kmRecorridosDeCubierta([tramo], () => 4000, 50_000)).toBe(53_000);
    const r = recorridoDeCubierta([], { tipo: "vehiculo", patente: "X", posicion: 1, desde: "2026-01-01", kmDesde: 1000, kmActual: 4000 }, (d) => d, [], 50_000);
    expect(r.totalKm).toBe(53_000);
    expect(r.lineas[0]).toMatchObject({ donde: "Km que ya traía", km: 50_000 });
  });

  it("km_previos: vacío es 0; entero de cero o más; lo demás es 400", () => {
    expect(kmPreviosValido(undefined)).toBe(0);
    expect(kmPreviosValido("")).toBe(0);
    expect(kmPreviosValido(80_000)).toBe(80_000);
    for (const malo of [-1, 1.5, "80000", Number.NaN]) expect(() => kmPreviosValido(malo)).toThrow(/entero/);
  });

  it("una usada puesta con 80.000 km previos suma al total desde el primer día; editarla lo corrige", async () => {
    const r = await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.camion2, posicion: 9, fecha: "2026-06-01", km: 150_000, nueva: { modelo_id: 1, codigo: "COR 2000", km_previos: 80_000 } });
    expect(r.status).toBe(200);
    const c = (await api("GET", `/taller/cubiertas?grupo=en_uso&truck_id=${ids.camion2}`, "mecanico")).body.data.find((x: any) => x.posicion === 9);
    expect(c).toMatchObject({ km_previos: 80_000, km_recorridos: 80_000 });
    const e = await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, km_previos: 90_000 });
    expect(e.status).toBe(200);
    expect((await una(c.id)).km_recorridos).toBe(90_000);
    expect((await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version + 1, km_previos: -5 })).status).toBe(400);
    expect((await una(c.id)).km_previos).toBe(90_000);
  });

  it("al dar de alta usadas en el stock, cada una trae sus km; en las nuevas se ignoran", async () => {
    const u = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-06-02", estado: "usada", codigos: ["COR 2100", "COR 2101"], km_previos: 40_000 });
    expect(u.status).toBe(201);
    const n = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-06-02", estado: "nueva", codigos: ["COR 2102"], km_previos: 40_000 });
    expect(n.status).toBe(201);
    const stock = (await api("GET", "/taller/cubiertas?grupo=stock&q=cor21", "mecanico")).body.data as any[];
    expect(stock.filter((c) => c.estado === "stock_usada").map((c) => c.km_previos)).toEqual([40_000, 40_000]);
    expect(stock.find((c) => c.estado === "stock_nueva").km_previos).toBe(0);
    expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-06-02", estado: "usada", codigos: ["COR 2200"], km_previos: -1 })).status).toBe(400);
  });
});
