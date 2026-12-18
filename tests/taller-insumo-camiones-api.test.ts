import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Asignar matrículas desde el modelo de filtro: una sola ruta que deja `camion_insumos` igual a la lista para ese modelo y ese tipo,
 * contra una D1 de verdad. Las dos entradas (desde el camión y desde el modelo) escriben la misma tabla.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, t3: 0, admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";

async function camion(plate: string) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'TRACTOR DOBLE EJE', 0, 1000, 0, 'disponible', 'camion')")
    .bind(plate)
    .run();
  return r.meta.last_row_id as number;
}
async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await camion("INS 0001");
  ids.t2 = await camion("INS 0002");
  ids.t3 = await camion("INS 0003");
  ids.admin = await usuario("a@ins.test", "admin");
  ids.encargado = await usuario("e@ins.test", "encargado");
  ids.mecanico = await usuario("m@ins.test", "mecanico");
  ids.lector = await usuario("l@ins.test", "lector");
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

const nuevoModelo = async (tipo: string, modelo: string) => (await api("POST", "/taller/insumos", "mecanico", { tipo, marca: "Mann", modelo })).body.data.id as number;
const de = async (tipo: string) => ((await api("GET", "/taller/asignaciones", "mecanico")).body.data as any[]).filter((a) => a.tipo === tipo).map((a) => [a.truck_id, a.insumo_id]);

describe("las matrículas que usan un modelo", () => {
  it("la lista completa deja asignadas esas matrículas y nada más", async () => {
    const a = await nuevoModelo("aceite_motor", "W 962");
    const r = await api("PUT", `/taller/insumos/${a}/camiones`, "mecanico", { truck_ids: [ids.t1, ids.t2] });
    expect(r.status).toBe(200);
    expect(r.body.data.cambiaron).toEqual([]);
    expect(await de("aceite_motor")).toEqual(expect.arrayContaining([[ids.t1, a], [ids.t2, a]]));
  });

  it("tildar una matrícula que usaba otro modelo del mismo tipo se la pasa y avisa cuál usaba", async () => {
    const a = await nuevoModelo("trampa_gasoil", "TG-A");
    const b = await nuevoModelo("trampa_gasoil", "TG-B");
    await api("PUT", `/taller/insumos/${a}/camiones`, "mecanico", { truck_ids: [ids.t1, ids.t2] });
    const r = await api("PUT", `/taller/insumos/${b}/camiones`, "mecanico", { truck_ids: [ids.t2, ids.t3] });
    expect(r.status).toBe(200);
    expect(r.body.data.cambiaron).toEqual([{ truck_id: ids.t2, antes: a }]);
    const ahora = await de("trampa_gasoil");
    expect(ahora).toEqual(expect.arrayContaining([[ids.t1, a], [ids.t2, b], [ids.t3, b]]));
    expect(ahora).toHaveLength(3);
  });

  it("destildar una matrícula la deja sin asignar para ese tipo, y no toca las de otro modelo", async () => {
    const a = await nuevoModelo("aire_exterior", "A-1");
    const b = await nuevoModelo("aire_exterior", "A-2");
    await api("PUT", `/taller/insumos/${a}/camiones`, "mecanico", { truck_ids: [ids.t1] });
    await api("PUT", `/taller/insumos/${b}/camiones`, "mecanico", { truck_ids: [ids.t2] });
    const r = await api("PUT", `/taller/insumos/${a}/camiones`, "mecanico", { truck_ids: [] });
    expect(r.status).toBe(200);
    expect(await de("aire_exterior")).toEqual([[ids.t2, b]]);
  });

  it("la misma asignación se ve igual desde el camión", async () => {
    const m = await nuevoModelo("cabina", "C-1");
    await api("PUT", `/taller/insumos/${m}/camiones`, "mecanico", { truck_ids: [ids.t3] });
    const desdeElCamion = (await api("GET", `/taller/camiones/${ids.t3}/insumos`, "mecanico")).body.data as any[];
    expect(desdeElCamion.find((a) => a.tipo === "cabina")?.insumo_id).toBe(m);
  });

  it("admin, encargado y mecánico escriben; el lector no (403) y no cambia nada", async () => {
    const m = await nuevoModelo("hidraulico", "H-1");
    for (const rol of ["admin", "encargado", "mecanico"] as const) expect((await api("PUT", `/taller/insumos/${m}/camiones`, rol, { truck_ids: [ids.t1] })).status).toBe(200);
    const antes = await de("hidraulico");
    expect((await api("PUT", `/taller/insumos/${m}/camiones`, "lector", { truck_ids: [] })).status).toBe(403);
    expect(await de("hidraulico")).toEqual(antes);
  });

  it("matrículas que no existen o un pedido mal armado son 400 y no escriben nada", async () => {
    const m = await nuevoModelo("diferencial", "D-1");
    expect((await api("PUT", `/taller/insumos/${m}/camiones`, "mecanico", { truck_ids: [ids.t1, 99999] })).status).toBe(400);
    expect((await api("PUT", `/taller/insumos/${m}/camiones`, "mecanico", { truck_ids: "x" })).status).toBe(400);
    expect((await api("PUT", `/taller/insumos/99999/camiones`, "mecanico", { truck_ids: [] })).status).toBe(404);
    expect(await de("diferencial")).toEqual([]);
  });
});
