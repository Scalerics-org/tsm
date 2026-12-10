import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseReal } from "./helpers/d1-real";

/**
 * La migración 0070 y el script aparte (Raúl, 10/12): el aceite de caja y el de diferencial pasan a ser dos tipos. Lo que estaba
 * cargado como «caja_diferencial» queda como DIFERENCIAL (con su stock y sus camiones) y el ANCAP 85W90 se pasa a CAJA con el script.
 */

let base: Awaited<ReturnType<typeof baseReal>>;
beforeAll(async () => {
  base = await baseReal();
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

const sentencias = (archivo: string) =>
  readFileSync(archivo, "utf8")
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter((s) => /^UPDATE /i.test(s));

const migracion = () => sentencias("migrations/0070_aceite_caja_y_diferencial.sql");
const script = () => sentencias("scripts/aceite-85w90-a-caja.sql");

const camionNuevo = async (patente: string) =>
  (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, 1, 0, 'disponible', 'camion')").bind(patente).run()).meta.last_row_id as number;

describe("0070 + script · aceite de caja y de diferencial", () => {
  it("la migración deja lo viejo como diferencial y el script pasa SOLO el 85W90 a caja", async () => {
    const db = base.db;
    const insumo = async (clase: string, tipo: string, marca: string, modelo: string) =>
      (await db.prepare("INSERT INTO insumos (clase, tipo, marca, modelo, unidad) VALUES (?, ?, ?, ?, 'L')").bind(clase, tipo, marca, modelo).run()).meta.last_row_id as number;
    // Los 4 insumos de producción.
    const motor = await insumo("aceite", "motor", "CASTROL", "15W40");
    const w140 = await insumo("aceite", "caja_diferencial", "ANCAP", "85W140");
    const w90 = await insumo("aceite", "caja_diferencial", "ANCAP", "85W90");
    const agua = await insumo("aceite", "agua", "FLETTGUARD", "AZUL");
    // Un filtro de caja: su tipo se llama «caja» y no tiene que cambiar.
    const filtroCaja = (await db.prepare("INSERT INTO insumos (clase, tipo, modelo, unidad) VALUES ('filtro', 'caja', 'FC1', 'u')").run()).meta.last_row_id as number;

    // 13 camiones con el 85W140 (y el motor); el 85W90 sin asignar.
    for (let n = 1; n <= 13; n++) {
      const camion = await camionNuevo(`ACE ${String(n).padStart(4, "0")}`);
      await db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, 'caja_diferencial', ?), (?, 'motor', ?), (?, 'caja', ?)").bind(camion, w140, camion, motor, camion, filtroCaja).run();
    }

    expect(migracion()).toHaveLength(2);
    expect(script()).toHaveLength(2);
    const correr = async (sqls: string[]) => {
      for (const s of sqls) await db.prepare(s).run();
    };
    const tipo = async (id: number) => (await db.prepare("SELECT tipo FROM insumos WHERE id = ?").bind(id).first<{ tipo: string }>())!.tipo;
    const asignaciones = async (tipoDeLaAsignacion: string) =>
      (await db.prepare("SELECT insumo_id, COUNT(*) AS n FROM camion_insumos WHERE tipo = ? GROUP BY insumo_id").bind(tipoDeLaAsignacion).all<{ insumo_id: number; n: number }>()).results;

    await correr(migracion());
    // Después de la 0070 los dos son de diferencial y los 13 camiones siguen con el 85W140.
    expect(await tipo(w140)).toBe("aceite_diferencial");
    expect(await tipo(w90)).toBe("aceite_diferencial");
    expect(await asignaciones("aceite_diferencial")).toEqual([{ insumo_id: w140, n: 13 }]);

    await correr(script());
    // Con el script: el 85W140 sigue siendo diferencial con sus 13 camiones; el 85W90 es de caja; motor, agua y filtro intactos.
    expect(await tipo(w140)).toBe("aceite_diferencial");
    expect(await tipo(w90)).toBe("aceite_caja");
    expect(await tipo(motor)).toBe("motor");
    expect(await tipo(agua)).toBe("agua");
    expect(await tipo(filtroCaja)).toBe("caja");
    expect(await asignaciones("aceite_diferencial")).toEqual([{ insumo_id: w140, n: 13 }]);
    expect(await asignaciones("aceite_caja")).toEqual([]);
    expect(await asignaciones("motor")).toEqual([{ insumo_id: motor, n: 13 }]);
    expect(await asignaciones("caja")).toEqual([{ insumo_id: filtroCaja, n: 13 }]);
    expect(await asignaciones("caja_diferencial")).toEqual([]);

    // Correr las dos otra vez no cambia nada.
    await correr(migracion());
    await correr(script());
    expect(await tipo(w140)).toBe("aceite_diferencial");
    expect(await tipo(w90)).toBe("aceite_caja");
    expect(await asignaciones("aceite_diferencial")).toEqual([{ insumo_id: w140, n: 13 }]);
  });

  it("si el 85W90 ya tuviera camiones asignados, se van con él a caja", async () => {
    const db = base.db;
    const camion = await camionNuevo("ACE 9999");
    const w90 = (await db.prepare("INSERT INTO insumos (clase, tipo, marca, modelo, unidad) VALUES ('aceite', 'aceite_diferencial', 'ANCAP', '85W90', 'L')").run()).meta.last_row_id as number;
    await db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, 'aceite_diferencial', ?)").bind(camion, w90).run();
    for (const s of script()) await db.prepare(s).run();
    const fila = await db.prepare("SELECT tipo FROM camion_insumos WHERE truck_id = ? AND insumo_id = ?").bind(camion, w90).first<{ tipo: string }>();
    expect(fila!.tipo).toBe("aceite_caja");
  });
});
