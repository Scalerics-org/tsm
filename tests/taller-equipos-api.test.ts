import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Equipos contra una D1 de verdad, por la API como la usa Raúl: el remolque no tiene tacógrafo, los km de sus cubiertas salen del
 * tacógrafo del tractor que lo lleva, y el contador no se corta al cambiar de tractor.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, r: 0, mecanico: 0, encargado: 0, lector: 0 };
type Rol = "mecanico" | "encargado" | "lector";

async function camion(plate: string, clase: string, km: number, tipo: string) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, ?, 0, ?, 0, 'disponible', ?)")
    .bind(plate, tipo, km, clase)
    .run();
  return r.meta.last_row_id as number;
}
async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await camion("EQA 0001", "camion", 300_000, "CAMION TRACTOR");
  ids.t2 = await camion("EQA 0002", "camion", 80_000, "CAMION TRACTOR");
  ids.r = await camion("EQA 0101", "remolque", 0, "SEMIREMOLQUE 3 EJES");
  ids.mecanico = await usuario("m@eqa.test", "mecanico");
  ids.encargado = await usuario("e@eqa.test", "encargado");
  ids.lector = await usuario("l@eqa.test", "lector");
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

const tacografo = (id: number, km: number) => base.db.prepare("UPDATE trucks SET odometer_km = ? WHERE id = ?").bind(km, id).run();
const cubierta = async (codigo: string) => ((await api("GET", "/taller/cubiertas", "mecanico")).body.data as any[]).find((c) => c.codigo === codigo);
const poner = (posicion: number, codigo: string, fecha: string, km: number) =>
  api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.r, posicion, fecha, km, nueva: { modelo_id: 1, codigo } });
const abierto = async () => ((await api("GET", "/taller/equipos", "mecanico")).body.data.enganches as any[]).find((e) => e.remolque_id === ids.r && e.hasta == null);

describe("equipos por la API", () => {
  it("sin tractor enganchado no se puede cargar un km en el remolque", async () => {
    const r = await poner(1, "EQ 1", "2026-06-01", 300_000);
    expect(r.status).toBe(400);
    expect(r.body.error ?? r.body.message ?? JSON.stringify(r.body)).toContain("enganch");
  });

  it("engancha, y una cubierta puesta con el km del tractor suma lo que avanza el tacógrafo del tractor", async () => {
    const e = await api("POST", "/taller/equipos/enganchar", "mecanico", { remolque_id: ids.r, tractor_id: ids.t1, fecha: "2026-06-01", km_tractor_nuevo: 300_000, visto: { abierto_del_remolque: null, abierto_del_tractor: null } });
    expect(e.status).toBe(200);
    expect((await poner(1, "EQ 1", "2026-06-01", 300_000)).status).toBe(200);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(0);
    await tacografo(ids.t1, 312_000);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(12_000);
  });

  it("al cambiar de tractor el contador sigue donde quedó y la cubierta sigue sumando", async () => {
    await tacografo(ids.t1, 320_000);
    const viejo = await abierto();
    const r = await api("POST", "/taller/equipos/enganchar", "encargado", {
      remolque_id: ids.r,
      tractor_id: ids.t2,
      fecha: "2026-09-01",
      km_tractor_viejo: 320_000,
      km_tractor_nuevo: 80_000,
      visto: { abierto_del_remolque: viejo.id, abierto_del_tractor: null },
    });
    expect(r.status).toBe(200);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(20_000);
    await tacografo(ids.t2, 85_000);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(25_000);
    // el tractor que se soltó ya no mueve al remolque
    await tacografo(ids.t1, 999_000);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(25_000);
  });

  it("una cubierta puesta con el km del segundo tractor queda en el contador del equipo", async () => {
    expect((await poner(2, "EQ 2", "2026-10-01", 83_000)).status).toBe(200);
    const c = await cubierta("EQ 2");
    expect(c.tramos[0].km_desde).toBe(323_000);
    expect(c.km_recorridos).toBe(2_000); // el tractor va por 85.000: 85.000 − 83.000
  });

  it("si el odómetro del tractor retrocede, el contador no resta", async () => {
    await tacografo(ids.t2, 70_000);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(20_000);
    await tacografo(ids.t2, 85_000);
  });

  it("sacar una cubierta sin decir km usa el contador de hoy", async () => {
    const c = await cubierta("EQ 2");
    const r = await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: { id: c.id, version: c.version }, fecha: "2026-12-01" });
    expect(r.status).toBe(200);
    const despues = await cubierta("EQ 2");
    expect(despues.tramos[0]).toMatchObject({ km_hasta: 325_000 });
  });

  it("GET equipos: lo ve el lector, con el contador de hoy; escribir es del mecánico y la oficina", async () => {
    const r = await api("GET", "/taller/equipos", "lector");
    expect(r.status).toBe(200);
    expect(r.body.data.km_equipo_hoy[ids.r]).toBe(325_000);
    expect((await api("POST", "/taller/equipos/desenganchar", "lector", { remolque_id: ids.r })).status).toBe(403);
  });

  it("el tacógrafo conocido de un tractor en una fecha sale de las surtidas y las lecturas", async () => {
    await base.db.prepare("INSERT INTO fuel_logs (truck_id, odometer_km, liters, logged_at) VALUES (?, 310000, 200, '2026-08-10 10:00:00')").bind(ids.t1).run();
    await base.db.prepare("INSERT INTO lecturas_odometro (truck_id, periodo, kilometraje, tomada_at) VALUES (?, '2026-08', 314500, '2026-08-20 09:00:00')").bind(ids.t1).run();
    const entre = await api("GET", `/taller/equipos/odometro/${ids.t1}?fecha=2026-08-15`, "mecanico");
    expect(entre.body.data).toMatchObject({ km: 310_000, fecha: "2026-08-10", fuente: "surtida" });
    const despues = await api("GET", `/taller/equipos/odometro/${ids.t1}?fecha=2026-08-25`, "mecanico");
    expect(despues.body.data).toMatchObject({ km: 314_500, fuente: "lectura" });
    const antes = await api("GET", `/taller/equipos/odometro/${ids.t1}?fecha=2026-01-01`, "mecanico");
    expect(antes.body.data).toMatchObject({ km: 310_000, fecha: "2026-08-10" }); // la más cercana posterior
  });

  it("desengancha: el contador queda fijo y ya no se pueden cargar km nuevos", async () => {
    const ab = await abierto();
    const r = await api("POST", "/taller/equipos/desenganchar", "mecanico", { remolque_id: ids.r, fecha: "2026-12-05", km_tractor_viejo: 86_000, visto: { abierto_del_remolque: ab.id, abierto_del_tractor: null } });
    expect(r.status).toBe(200);
    await tacografo(ids.t2, 120_000);
    expect((await cubierta("EQ 1")).km_recorridos).toBe(26_000);
    expect((await poner(3, "EQ 3", "2026-12-06", 1)).status).toBe(400);
  });
});
