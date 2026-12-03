import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseReal } from "./helpers/d1-real";

/**
 * La migración 0064 (services, insumos y mecánicos en la base) contra una D1 de verdad: los CHECK y los índices únicos son lo
 * que impide dejar la base en un estado imposible, y con un fake eso no se prueba.
 */

let base: Awaited<ReturnType<typeof baseReal>>;
let db: D1Database;

beforeAll(async () => {
  base = await baseReal();
  db = base.db;
  await db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status) VALUES ('MIG 0001','','',2020,'',0,1000,2,'disponible')").run();
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

const falla = (p: Promise<unknown>) => expect(p).rejects.toThrow(/UNIQUE|CHECK|constraint|FOREIGN/i);

describe("la migración 0064", () => {
  it("`trucks.intervalo_service_km` existe y arranca en NULL (= el del tipo de vehículo)", async () => {
    const t = await db.prepare("SELECT intervalo_service_km FROM trucks WHERE plate = 'MIG 0001'").first<any>();
    expect(t.intervalo_service_km).toBeNull();
  });

  it("los mecánicos: un nombre una sola vez, sin distinguir mayúsculas, y arrancan activos", async () => {
    await db.prepare("INSERT INTO mecanicos (nombre) VALUES ('Raúl')").run();
    await falla(db.prepare("INSERT INTO mecanicos (nombre) VALUES ('raúl')").run());
    expect((await db.prepare("SELECT activo FROM mecanicos WHERE nombre = 'Raúl'").first<any>()).activo).toBe(1);
  });

  it("los insumos: la clase y la unidad son de una lista", async () => {
    await db.prepare("INSERT INTO insumos (clase, tipo, marca, modelo, unidad) VALUES ('filtro', 'aceite_motor', 'Mann', 'W 962', 'u')").run();
    await falla(db.prepare("INSERT INTO insumos (clase, tipo, modelo, unidad) VALUES ('grasa', 'x', 'y', 'u')").run());
    await falla(db.prepare("INSERT INTO insumos (clase, tipo, modelo, unidad) VALUES ('filtro', 'x', 'y', 'kg')").run());
  });

  it("un service guarda su camión, y no puede ser de un camión que no existe", async () => {
    await db.prepare("INSERT INTO taller_services (truck_id, fecha, km) VALUES (1, '2026-12-01', 198500)").run();
    await falla(db.prepare("INSERT INTO taller_services (truck_id, fecha, km) VALUES (999, '2026-12-01', 1)").run());
    const s = await db.prepare("SELECT tipos, obs, es_carga_inicial, version FROM taller_services").first<any>();
    expect(s).toEqual({ tipos: "", obs: "", es_carga_inicial: 0, version: 1 });
  });

  it("los ítems: la acción es de una lista y se borran con su service", async () => {
    const ins = (accion: string) =>
      db.prepare("INSERT INTO taller_service_items (service_id, seccion, pieza, accion) VALUES (1, 'Filtros', 'Filtro de cabina', ?)").bind(accion).run();
    await ins("nuevo");
    await falla(ins("roto"));
    await db.prepare("DELETE FROM taller_services WHERE id = 1").run();
    expect((await db.prepare("SELECT COUNT(*) AS n FROM taller_service_items").first<any>()).n).toBe(0);
  });

  it("el stock: la existencia es la suma de los movimientos y puede quedar negativa", async () => {
    await db.prepare("INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad) VALUES (1, '2026-12-01', 10)").run();
    await db.prepare("INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad) VALUES (1, '2026-12-02', -12)").run();
    const r = await db.prepare("SELECT SUM(cantidad) AS e FROM insumo_movimientos WHERE insumo_id = 1").first<any>();
    expect(r.e).toBe(-2);
    await falla(db.prepare("INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad) VALUES (999, '2026-12-01', 1)").run());
  });

  it("un camión tiene un solo insumo por tipo", async () => {
    await db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (1, 'aceite_motor', 1)").run();
    await falla(db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (1, 'aceite_motor', 1)").run());
  });

  it("no hay ninguna clave foránea a users (created_by y user_id son enteros sueltos)", async () => {
    for (const tabla of ["mecanicos", "insumos", "taller_services", "taller_service_items", "insumo_movimientos", "camion_insumos"]) {
      const { results } = await db.prepare(`PRAGMA foreign_key_list(${tabla})`).all<any>();
      expect(results.filter((f) => f.table === "users")).toEqual([]);
    }
  });

  it("es aditiva: las tablas de antes siguen y no se rehizo ninguna", async () => {
    const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<any>();
    const nombres = results.map((r) => r.name);
    for (const t of ["trucks", "users", "cubiertas", "cubierta_modelos", "taller_candado"]) expect(nombres).toContain(t);
  });
});
