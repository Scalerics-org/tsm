import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseReal } from "./helpers/d1-real";

/** El script scripts/filtros-aire-exterior-interior.sql contra una base con los datos de producción del 18/12 (SCAL-314). */

let base: Awaited<ReturnType<typeof baseReal>>;

const sentencias = readFileSync("scripts/filtros-aire-exterior-interior.sql", "utf8")
  .split("\n")
  .filter((l) => !l.trim().startsWith("--"))
  .join("\n")
  .split(/;\s*(?:\n|$)/)
  .map((s) => s.replace(/--.*$/gm, "").replace(/\s+/g, " ").trim())
  .filter(Boolean);

const correrScript = async () => {
  for (const s of sentencias) await base.db.prepare(s).run();
};
const all = async <T,>(sql: string) => ((await base.db.prepare(sql).all<T>()).results ?? []) as T[];
const insumo = async (tipo: string, modelo: string, activo = 1, clase = "filtro") =>
  (await base.db.prepare("INSERT INTO insumos (clase, tipo, marca, modelo, unidad, activo) VALUES (?, ?, '', ?, 'u', ?)").bind(clase, tipo, modelo, activo).run()).meta.last_row_id as number;
const camion = async (plate: string) =>
  (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION CHICO', 0, 10000, 0, 'disponible', 'camion')").bind(plate).run()).meta.last_row_id as number;
const asignar = (t: number, tipo: string, i: number) => base.db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, ?, ?)").bind(t, tipo, i).run();
const mov = (i: number, cantidad: number, obs = "") => base.db.prepare("INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad, obs) VALUES (?, '2026-12-01', ?, ?)").bind(i, cantidad, obs).run();

const id: Record<string, number> = {};

beforeAll(async () => {
  base = await baseReal();
  // Los mismos ids que producción: los inserta en orden hasta llegar a cada uno.
  const relleno = async (hasta: number) => {
    while (((await base.db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM insumos").first<{ m: number }>())?.m ?? 0) < hasta - 1) await insumo("hidraulico", `relleno`, 0);
  };
  await relleno(9);
  id.w9 = await insumo("caja", "W9023/1");
  id.w10 = await insumo("diferencial", "W9023/1");
  await relleno(14);
  id.c14 = await insumo("aire_motor", "MANN FILTER C17308");
  await relleno(17);
  id.p17 = await insumo("aire_motor", "DOWNALSON P636521");
  await relleno(23);
  id.p23 = await insumo("aire_motor", "DOWNALSON P953210 EX ALTO");
  await relleno(30);
  id.p30 = await insumo("aire_motor", "DOWNALSON P953211");
  expect([id.w9, id.w10, id.c14, id.p17, id.p23, id.p30]).toEqual([9, 10, 14, 17, 23, 30]);

  id.t4238 = await camion("GTP 4238");
  id.t4414 = await camion("GTP 4414");
  id.t4382 = await camion("GTP 4382");
  await asignar(id.t4238, "aire_motor", 23);
  await asignar(id.t4414, "aire_motor", 14);
  await asignar(id.t4238, "caja", 9);
  await asignar(id.t4238, "diferencial", 10);
  await asignar(id.t4382, "diferencial", 10);
  await mov(9, 18, "compra");
  await mov(10, 14, "compra");
  await mov(10, -1, "uso");
  await mov(9, 1, "ajuste");
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("scripts/filtros-aire-exterior-interior.sql", () => {
  it("clasifica los aires, mueve las asignaciones y reasigna el P636521 a la GTP 4238", async () => {
    await correrScript();
    const tipos = Object.fromEntries((await all<{ id: number; tipo: string }>("SELECT id, tipo FROM insumos WHERE id IN (14, 17, 23, 30)")).map((r) => [r.id, r.tipo]));
    expect(tipos).toEqual({ 14: "aire_exterior", 17: "aire_interior", 23: "aire_exterior", 30: "aire_exterior" });
    const a4238 = await all<{ tipo: string; insumo_id: number }>(`SELECT tipo, insumo_id FROM camion_insumos WHERE truck_id = ${id.t4238} ORDER BY tipo`);
    expect(a4238).toEqual([
      { tipo: "aire_exterior", insumo_id: 23 },
      { tipo: "aire_interior", insumo_id: 17 },
      { tipo: "caja", insumo_id: 9 },
      { tipo: "diferencial", insumo_id: 9 },
    ]);
    expect(await all(`SELECT 1 FROM camion_insumos WHERE tipo = 'aire_motor'`)).toEqual([]);
    expect(await all(`SELECT tipo FROM camion_insumos WHERE truck_id = ${id.t4414}`)).toEqual([{ tipo: "aire_exterior" }]);
  });

  it("une el 10 en el 9: queda en 14, el 10 de baja, el 9 sirve para diferencial y la historia sigue", async () => {
    const [{ total }] = await all<{ total: number }>("SELECT ROUND(SUM(cantidad), 2) AS total FROM insumo_movimientos WHERE insumo_id = 9");
    expect(total).toBe(14);
    expect(await all("SELECT 1 FROM insumo_movimientos WHERE insumo_id = 10")).toEqual([]);
    const ajustes = await all<{ cantidad: number; obs: string }>("SELECT cantidad, obs FROM insumo_movimientos WHERE obs LIKE 'unificación%'");
    expect(ajustes).toEqual([{ cantidad: -18, obs: "unificación: Raúl contó 14 en total (18/12)" }]);
    expect((await all<{ activo: number }>("SELECT activo FROM insumos WHERE id = 10"))[0].activo).toBe(0);
    expect(await all("SELECT insumo_id, tipo FROM insumo_tipos_extra")).toEqual([{ insumo_id: 9, tipo: "diferencial" }]);
    expect(await all(`SELECT insumo_id FROM camion_insumos WHERE truck_id = ${id.t4382}`)).toEqual([{ insumo_id: 9 }]);
  });

  it("es idempotente: una segunda corrida no cambia nada", async () => {
    const foto = async () => JSON.stringify([await all("SELECT * FROM insumos ORDER BY id"), await all("SELECT * FROM camion_insumos ORDER BY truck_id, tipo"), await all("SELECT insumo_id, fecha, cantidad, obs FROM insumo_movimientos ORDER BY id"), await all("SELECT * FROM insumo_tipos_extra")]);
    const antes = await foto();
    await correrScript();
    expect(await foto()).toBe(antes);
  });
});
