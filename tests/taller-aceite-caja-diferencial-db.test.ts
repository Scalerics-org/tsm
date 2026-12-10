import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseReal } from "./helpers/d1-real";

/**
 * La migración 0070 (Raúl, 10/12): el aceite de caja y el de diferencial pasan a ser dos tipos. Lo que ya estaba cargado como
 * «caja_diferencial» queda como aceite de caja, con su stock y su asignación a cada camión; los services guardados no se tocan.
 */

let base: Awaited<ReturnType<typeof baseReal>>;
beforeAll(async () => {
  base = await baseReal();
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

const sentencias = () =>
  readFileSync("migrations/0070_aceite_caja_y_diferencial.sql", "utf8")
    .split("\n")
    .filter((l) => /^UPDATE /i.test(l.trim()));

describe("0070 · aceite de caja y de diferencial", () => {
  it("reclasifica lo viejo como aceite de caja y deja intacto lo demás", async () => {
    const db = base.db;
    const camion = (await db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('ACE 0001', '', '', 0, 'CAMION TRACTOR', 0, 1, 0, 'disponible', 'camion')").run()).meta.last_row_id as number;
    const nuevo = async (clase: string, tipo: string, modelo: string) =>
      (await db.prepare("INSERT INTO insumos (clase, tipo, modelo, unidad) VALUES (?, ?, ?, ?)").bind(clase, tipo, modelo, clase === "filtro" ? "u" : "L").run()).meta.last_row_id as number;
    const viejo = await nuevo("aceite", "caja_diferencial", "80W90");
    const motor = await nuevo("aceite", "motor", "15W40");
    const filtroCaja = await nuevo("filtro", "caja", "FC1");
    await db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, 'caja_diferencial', ?), (?, 'motor', ?), (?, 'caja', ?)").bind(camion, viejo, camion, motor, camion, filtroCaja).run();

    expect(sentencias()).toHaveLength(2);
    for (const s of sentencias()) await db.prepare(s).run();

    const tipo = async (id: number) => (await db.prepare("SELECT tipo FROM insumos WHERE id = ?").bind(id).first<{ tipo: string }>())!.tipo;
    expect(await tipo(viejo)).toBe("aceite_caja");
    expect(await tipo(motor)).toBe("motor");
    expect(await tipo(filtroCaja)).toBe("caja");
    const asig = await db.prepare("SELECT tipo, insumo_id FROM camion_insumos WHERE truck_id = ? ORDER BY tipo").bind(camion).all<{ tipo: string; insumo_id: number }>();
    expect(asig.results).toEqual([
      { tipo: "aceite_caja", insumo_id: viejo },
      { tipo: "caja", insumo_id: filtroCaja },
      { tipo: "motor", insumo_id: motor },
    ]);
    // Y ahora el mismo camión puede tener, además, un aceite de diferencial: antes no había dónde.
    const dif = await nuevo("aceite", "aceite_diferencial", "85W140");
    await db.prepare("INSERT INTO camion_insumos (truck_id, tipo, insumo_id) VALUES (?, 'aceite_diferencial', ?)").bind(camion, dif).run();
    expect((await db.prepare("SELECT COUNT(*) AS n FROM camion_insumos WHERE truck_id = ?").bind(camion).first<{ n: number }>())!.n).toBe(4);
  });

  it("correrla otra vez no cambia nada", async () => {
    for (const s of sentencias()) await base.db.prepare(s).run();
    expect((await base.db.prepare("SELECT COUNT(*) AS n FROM insumos WHERE tipo = 'caja_diferencial'").first<{ n: number }>())!.n).toBe(0);
  });
});
