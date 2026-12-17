import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * SCAL-299: entradas mal armadas en el Taller tienen que dar 400 (con un mensaje que el usuario entienda), no 500. Antes:
 *  - POST /taller/baterias/poner pasaba `truck_id` sin validar a un bind.
 *  - PUT /taller/insumos/:id/camiones armaba un IN (?,…) sin tope; D1 corta en 100 parámetros.
 *  - PUT /taller/camiones/:id/insumos con `asignaciones: []` llegaba a db.batch([]).
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
let mecanico = 0;
let camion = 0;
let insumo = 0;

beforeAll(async () => {
  base = await baseReal();
  mecanico = (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('m@e.test', 'x', 'm', 'mecanico')").run()).meta.last_row_id as number;
  camion = (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('EM 0001', '', '', 0, 'CAMION TRACTOR', 0, 1, 0, 'disponible', 'camion')").run()).meta.last_row_id as number;
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

async function api(metodo: string, url: string, json?: unknown) {
  const token = await signToken({ id: mecanico, name: "m", role: "mecanico", driver_id: null, truck_id: null, email: null } as never, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method: metodo, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as never,
  );
  const texto = await res.text();
  return { status: res.status, body: (() => { try { return JSON.parse(texto); } catch { return null; } })() as any };
}

describe("POST /taller/baterias/poner", () => {
  it.each([
    ["texto", "abc"],
    ["negativo", -1],
    ["cero", 0],
    ["decimal", 1.5],
    ["null", null],
    ["objeto", { a: 1 }],
    ["enorme", 1e30],
    ["falta", undefined],
  ])("truck_id %s da 400", async (_n, truck_id) => {
    const r = await api("POST", "/taller/baterias/poner", { bateria_id: 1, truck_id, posicion: 1, fecha: "2026-12-01" });
    expect(r.status).toBe(400);
    expect(r.body?.success).toBe(false);
  });

  it("un camión que no existe sigue dando 404 y no 500", async () => {
    const r = await api("POST", "/taller/baterias/poner", { bateria_id: 1, truck_id: 999999, posicion: 1, fecha: "2026-12-01" });
    expect([404, 400]).toContain(r.status);
  });
});

describe("PUT /taller/insumos/:id/camiones", () => {
  beforeAll(async () => {
    const r = await api("POST", "/taller/insumos", { tipo: "motor", modelo: "Aceite EM", marca: "X" });
    insumo = r.body.data.id;
  });

  it("con más de 100 matrículas no da 500 (no existen: 400 con el mensaje de siempre)", async () => {
    const ids = Array.from({ length: 150 }, (_, i) => 1000 + i);
    const r = await api("PUT", `/taller/insumos/${insumo}/camiones`, { truck_ids: ids });
    expect(r.status).toBe(400);
  });

  it("con más de 100 matrículas que SÍ existen las asigna todas (se parte la consulta)", async () => {
    const ids: number[] = [camion];
    for (let i = 0; i < 120; i++) {
      ids.push((await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, 1, 0, 'disponible', 'camion')").bind(`EM ${String(i + 10).padStart(4, "0")}`).run()).meta.last_row_id as number);
    }
    const r = await api("PUT", `/taller/insumos/${insumo}/camiones`, { truck_ids: ids });
    expect(r.status).toBe(200);
    const n = (await base.db.prepare("SELECT COUNT(*) AS n FROM camion_insumos WHERE insumo_id = ?").bind(insumo).first<{ n: number }>())!.n;
    expect(n).toBe(ids.length);
  });

  it("una lista enorme (más de lo razonable) se rechaza con 400", async () => {
    const ids = Array.from({ length: 5000 }, (_, i) => i + 1);
    expect((await api("PUT", `/taller/insumos/${insumo}/camiones`, { truck_ids: ids })).status).toBe(400);
  });

  it("la lista vacía sigue valiendo (deja el modelo sin camiones)", async () => {
    expect((await api("PUT", `/taller/insumos/${insumo}/camiones`, { truck_ids: [] })).status).toBe(200);
  });
});

describe("PUT /taller/camiones/:id/insumos", () => {
  it("con asignaciones: [] no da 500", async () => {
    const r = await api("PUT", `/taller/camiones/${camion}/insumos`, { asignaciones: [] });
    expect(r.status).toBe(200);
  });

  it("sin asignaciones o con algo que no es lista da 400", async () => {
    expect((await api("PUT", `/taller/camiones/${camion}/insumos`, {})).status).toBe(400);
    expect((await api("PUT", `/taller/camiones/${camion}/insumos`, { asignaciones: "x" })).status).toBe(400);
  });
});

describe("barrido: ninguna escritura del Taller da 500 con ids raros", () => {
  // Se probó a mano con 13 campos x 9 valores (2100 pedidos, sin ningún 500); acá una muestra para que el test no tarde minutos.
  const RAROS: unknown[] = ["abc", -1, null, { a: 1 }, 1e30];
  const CAMPOS = ["truck_id", "bateria_id", "cubierta_id", "insumo_id", "posicion"];
  const RUTAS: [string, string][] = [
    ["POST", "/taller/baterias"], ["POST", "/taller/baterias/ya-puesta"], ["POST", "/taller/baterias/sacar"], ["POST", "/taller/baterias/baja"],
    ["POST", "/taller/baterias/cantidad"], ["POST", "/taller/cubiertas/compras"], ["POST", "/taller/cubiertas/poner"], ["POST", "/taller/cubiertas/varias"],
    ["POST", "/taller/cubiertas/mover"], ["POST", "/taller/cubiertas/sacar"], ["POST", "/taller/cubiertas/baja"], ["POST", "/taller/cubiertas/rotar"],
    ["POST", "/taller/equipos/enganchar"], ["POST", "/taller/equipos/desenganchar"], ["POST", "/taller/repuestos/movimiento"], ["POST", "/taller/repuestos/editar"],
    ["POST", "/taller/services"], ["POST", "/taller/insumos/1/movimientos"],
  ];
  it.each(RUTAS)("%s %s", async (metodo, ruta) => {
    const malos: string[] = [];
    for (const campo of CAMPOS) {
      for (const valor of RAROS) {
        const r = await api(metodo, ruta, { [campo]: valor, fecha: "2026-12-01", truck_id: 1, bateria_id: 1, ...{ [campo]: valor } });
        if (r.status >= 500) malos.push(`${campo}=${JSON.stringify(valor)} → ${r.status}`);
      }
    }
    expect(malos, malos.join("\n")).toEqual([]);
  }, 120_000);
});