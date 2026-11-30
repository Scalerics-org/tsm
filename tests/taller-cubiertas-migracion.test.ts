import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseReal } from "./helpers/d1-real";

/**
 * La migración 0062 (cubiertas en la base) contra una D1 de verdad: los índices y los CHECK son los que impiden que dos
 * personas dejen la base en un estado imposible, y con un fake eso no se prueba.
 */

let base: Awaited<ReturnType<typeof baseReal>>;
let db: D1Database;

beforeAll(async () => {
  base = await baseReal();
  db = base.db;
  await db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status) VALUES ('MIG 0001','','',2020,'',0,1000,2,'disponible')").run();
}, 120_000);
afterAll(async () => {
  await base?.cerrar();
});

const insertar = (codigo: string | null, estado: string, truck: number | null, posicion: number | null) =>
  db
    .prepare("INSERT INTO cubiertas (codigo, modelo_id, estado, truck_id, posicion) VALUES (?, 1, ?, ?, ?)")
    .bind(codigo, estado, truck, posicion)
    .run();

describe("la migración 0062", () => {
  it("trae los cuatro modelos que la maqueta tenía fijos", async () => {
    const { results } = await db.prepare("SELECT id, nombre, medida FROM cubierta_modelos ORDER BY id").all<any>();
    expect(results.map((m) => m.nombre)).toEqual(["Bridgestone R269", "Michelin X Multi Z", "Pirelli FR85", "Goodyear KMax D"]);
    expect(results.every((m) => m.medida === "295/80 R22.5")).toBe(true);
  });

  it("`trucks.disposicion_taller` existe y arranca en NULL para lo que ya estaba cargado", async () => {
    const t = await db.prepare("SELECT disposicion_taller FROM trucks WHERE plate = 'MIG 0001'").first<any>();
    expect(t.disposicion_taller).toBeNull();
  });

  it("el código es único sin distinguir mayúsculas, pero las cubiertas sin código no chocan entre sí", async () => {
    await insertar("N-1", "stock_nueva", null, null);
    await expect(insertar("n-1", "stock_nueva", null, null)).rejects.toThrow(/UNIQUE|constraint/i);
    await insertar(null, "stock_nueva", null, null);
    await insertar(null, "stock_nueva", null, null);
  });

  it("nunca dos cubiertas en uso en la misma posición del mismo camión; sí en otra posición o con una dada de baja", async () => {
    await insertar("P-1", "en_uso", 1, 1);
    await expect(insertar("P-2", "en_uso", 1, 1)).rejects.toThrow(/UNIQUE|constraint/i);
    await insertar("P-3", "en_uso", 1, 2);
    await insertar("P-4", "baja", null, null);
  });

  it("sólo las que están en uso tienen camión", async () => {
    await expect(insertar("Q-1", "stock_nueva", 1, null)).rejects.toThrow(/CHECK|constraint/i);
    await expect(insertar("Q-2", "en_uso", null, null)).rejects.toThrow(/CHECK|constraint/i);
  });

  it("el estado tiene que ser uno de los cuatro", async () => {
    await expect(insertar("Z-1", "perdida", null, null)).rejects.toThrow(/CHECK|constraint/i);
  });

  it("una cubierta tiene como mucho un tramo abierto", async () => {
    const c = await db.prepare("SELECT id FROM cubiertas WHERE codigo = 'P-1'").first<any>();
    await db.prepare("INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde) VALUES (?, 1, 1, '2026-12-01', 1000)").bind(c.id).run();
    await expect(
      db.prepare("INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde) VALUES (?, 1, 2, '2026-12-02', 1000)").bind(c.id).run(),
    ).rejects.toThrow(/UNIQUE|constraint/i);
    await db.prepare("UPDATE cubierta_tramos SET hasta = '2026-12-05', km_hasta = 1500 WHERE cubierta_id = ? AND hasta IS NULL").bind(c.id).run();
    await db.prepare("INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde) VALUES (?, 1, 2, '2026-12-05', 1500)").bind(c.id).run();
  });

  it("el candado deshace TODO el batch cuando lo que el usuario vio ya no está igual, y el resto no queda a medias", async () => {
    await expect(
      db.batch([
        db.prepare("UPDATE cubiertas SET obs = 'tocada' WHERE codigo = 'P-1'"),
        db.prepare("INSERT INTO taller_candado (ok) SELECT CASE WHEN (SELECT COUNT(*) FROM cubiertas WHERE codigo = 'P-1' AND version = 99) = 1 THEN 1 ELSE 0 END"),
      ]),
    ).rejects.toThrow(/CHECK|constraint/i);
    const p1 = await db.prepare("SELECT obs FROM cubiertas WHERE codigo = 'P-1'").first<any>();
    expect(p1.obs).toBe("");
    const { results } = await db.prepare("SELECT ok FROM taller_candado").all();
    expect(results).toEqual([]);
  });

  it("no tiene ninguna clave foránea a users (created_by va suelto)", async () => {
    const { results } = await db
      .prepare(
        `SELECT m.name AS tabla, f."table" AS destino FROM sqlite_master m, pragma_foreign_key_list(m.name) f
          WHERE m.type = 'table' AND m.name IN ('cubierta_modelos','cubiertas','cubierta_tramos','cubierta_balanceos','taller_candado')`,
      )
      .all<any>();
    expect(results.map((r) => r.destino)).not.toContain("users");
    expect(results.map((r) => r.destino)).toContain("trucks");
  });
});
