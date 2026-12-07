import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listarEnganches } from "../api/repos/enganches";
import { aplicarEquipo } from "../api/repos/taller-equipos";
import { baseReal } from "./helpers/d1-real";

/** Enganchar, cambiar de tractor y desenganchar contra una D1 de verdad: un solo batch, con candado, y los índices únicos. */

let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, r1: 0, r2: 0 };

async function camion(plate: string, clase: string, km: number) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'X', 0, ?, 0, 'disponible', ?)")
    .bind(plate, km, clase)
    .run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await camion("EQ 0001", "camion", 300_000);
  ids.t2 = await camion("EQ 0002", "camion", 80_000);
  ids.r1 = await camion("EQ 0101", "remolque", 0);
  ids.r2 = await camion("EQ 0102", "remolque", 0);
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

const sin = { abierto_del_remolque: null, abierto_del_tractor: null };

describe("equipos contra D1 real", () => {
  it("engancha, cambia de tractor y deja la historia", async () => {
    await aplicarEquipo(base.db, { remolque_id: ids.r1, tractor_id: ids.t1, fecha: "2026-06-01", km_tractor_nuevo: 300_000, visto: sin }, null);
    let todos = await listarEnganches(base.db);
    const abierto = todos.find((x) => x.remolque_id === ids.r1 && x.hasta == null)!;
    expect(abierto).toMatchObject({ tractor_id: ids.t1, km_tractor_desde: 300_000, km_equipo_desde: 300_000 });

    await aplicarEquipo(
      base.db,
      { remolque_id: ids.r1, tractor_id: ids.t2, fecha: "2026-09-01", km_tractor_viejo: 320_000, km_tractor_nuevo: 80_000, visto: { abierto_del_remolque: abierto.id, abierto_del_tractor: null } },
      null,
    );
    todos = await listarEnganches(base.db);
    const deR1 = todos.filter((x) => x.remolque_id === ids.r1);
    expect(deR1).toHaveLength(2);
    expect(deR1[0]).toMatchObject({ hasta: "2026-09-01", km_tractor_hasta: 320_000 });
    expect(deR1[1]).toMatchObject({ tractor_id: ids.t2, hasta: null, km_tractor_desde: 80_000, km_equipo_desde: 320_000 });
  });

  it("409 y nada escrito si otra persona ya cambió el enganche que se vio", async () => {
    const antes = await listarEnganches(base.db);
    await expect(
      aplicarEquipo(base.db, { remolque_id: ids.r1, tractor_id: null, fecha: "2026-12-01", km_tractor_viejo: 85_000, visto: { abierto_del_remolque: 1, abierto_del_tractor: null } }, null),
    ).rejects.toMatchObject({ estado: 409 });
    expect(await listarEnganches(base.db)).toEqual(antes);
  });

  it("enganchar el tractor ocupado suelta al otro remolque en el mismo paso", async () => {
    const abiertoR1 = (await listarEnganches(base.db)).find((x) => x.remolque_id === ids.r1 && x.hasta == null)!;
    const plan = await aplicarEquipo(
      base.db,
      { remolque_id: ids.r2, tractor_id: ids.t2, fecha: "2026-12-01", km_tractor_nuevo: 85_000, visto: { abierto_del_remolque: null, abierto_del_tractor: abiertoR1.id } },
      null,
    );
    expect(plan.avisos.join(" ")).toContain("EQ 0101");
    const todos = await listarEnganches(base.db);
    expect(todos.find((x) => x.id === abiertoR1.id)).toMatchObject({ hasta: "2026-12-01", km_tractor_hasta: 85_000 });
    expect(todos.filter((x) => x.hasta == null).map((x) => x.remolque_id)).toEqual([ids.r2]);
  });

  it("la base no deja dos enganches abiertos del mismo remolque ni del mismo tractor", async () => {
    await expect(
      base.db.prepare("INSERT INTO enganches (remolque_id, tractor_id, desde, km_tractor_desde, km_equipo_desde) VALUES (?, ?, '2026-12-02', 0, 0)").bind(ids.r2, ids.t1).run(),
    ).rejects.toThrow(/UNIQUE/i);
    await expect(
      base.db.prepare("INSERT INTO enganches (remolque_id, tractor_id, desde, km_tractor_desde, km_equipo_desde) VALUES (?, ?, '2026-12-02', 0, 0)").bind(ids.r1, ids.t2).run(),
    ).rejects.toThrow(/UNIQUE/i);
  });

  it("desengancha: el remolque queda sin tractor", async () => {
    const abierto = (await listarEnganches(base.db)).find((x) => x.remolque_id === ids.r2 && x.hasta == null)!;
    await aplicarEquipo(base.db, { remolque_id: ids.r2, tractor_id: null, fecha: "2026-12-05", km_tractor_viejo: 86_000, visto: { abierto_del_remolque: abierto.id, abierto_del_tractor: null } }, null);
    expect((await listarEnganches(base.db)).filter((x) => x.hasta == null)).toHaveLength(0);
  });
});
