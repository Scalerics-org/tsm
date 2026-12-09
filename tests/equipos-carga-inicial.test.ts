import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listarCubiertas } from "../api/repos/taller-cubiertas";
import { listarEnganches } from "../api/repos/enganches";
import { baseReal } from "./helpers/d1-real";

/**
 * El script de la carga inicial de equipos (scripts/equipos-carga-inicial.sql), contra una D1 de verdad y con el caso de Raúl:
 * cubiertas del remolque cargadas con km 0 (GBA 5708: TSM 82 y 83), una mayor al odómetro del tractor y una lejana. Se corre
 * sentencia por sentencia, igual que `wrangler d1 execute --file`, y se mira el informe que imprime.
 */

const SCRIPT = readFileSync(path.resolve(__dirname, "../scripts/equipos-carga-inicial.sql"), "utf8");
let base: Awaited<ReturnType<typeof baseReal>>;

const sentencias = () =>
  SCRIPT.split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Corre el script entero y devuelve las filas de cada tabla del informe, por nombre. */
async function correrScript(): Promise<Record<string, any[]>> {
  const informe: Record<string, any[]> = {};
  for (const s of sentencias()) {
    const r = await base.db.prepare(s).all<any>();
    for (const fila of r.results ?? []) if (fila?.informe) (informe[fila.informe] ??= []).push(fila);
  }
  return informe;
}

async function camion(plate: string, clase: string, km: number) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'X', 0, ?, 0, 'disponible', ?)")
    .bind(plate, km, clase)
    .run();
  return r.meta.last_row_id as number;
}

async function cubierta(codigo: string, truckId: number, posicion: number, desde: string, kmDesde: number) {
  const c = await base.db
    .prepare("INSERT INTO cubiertas (codigo, modelo_id, estado, truck_id, posicion, km_inicial, fecha_colocacion) VALUES (?, 1, 'en_uso', ?, ?, ?, ?)")
    .bind(codigo, truckId, posicion, kmDesde, desde)
    .run();
  await base.db.prepare("INSERT INTO cubierta_tramos (cubierta_id, truck_id, posicion, desde, km_desde) VALUES (?, ?, ?, ?, ?)").bind(c.meta.last_row_id, truckId, posicion, desde, kmDesde).run();
}

const ids = { t: 0, r: 0, t2: 0, r2: 0, t3: 0, r3: 0, t4: 0, r4: 0 };

beforeAll(async () => {
  base = await baseReal();
  ids.t = await camion("GTP 4325", "camion", 320_000);
  ids.r = await camion("GBA 5708", "remolque", 0);
  ids.t2 = await camion("GTP-4326", "camion", 150_000);
  ids.r2 = await camion("gba 5926", "remolque", 0);
  // El tacógrafo del GTP 4325: una surtida en marzo, otra en junio y una lectura en octubre.
  await base.db.prepare("INSERT INTO fuel_logs (truck_id, odometer_km, liters, logged_at) VALUES (?, 250000, 200, '2026-03-01 10:00:00')").bind(ids.t).run();
  await base.db.prepare("INSERT INTO fuel_logs (truck_id, odometer_km, liters, logged_at) VALUES (?, 280000, 200, '2026-06-01 10:00:00')").bind(ids.t).run();
  await base.db.prepare("INSERT INTO lecturas_odometro (truck_id, periodo, kilometraje, tomada_at) VALUES (?, '2026-10', 305000, '2026-10-01 09:00:00')").bind(ids.t).run();
  // Las cubiertas que Raúl cargó en el GBA 5708.
  await cubierta("TSM 82", ids.r, 1, "2026-03-10", 0);
  await cubierta("TSM 83", ids.r, 2, "2026-03-10", 0);
  await cubierta("TSM 84", ids.r, 3, "2026-06-05", 280_500); // bien
  await cubierta("TSM 85", ids.r, 4, "2026-06-05", 400_000); // mayor al odómetro de hoy del tractor
  await cubierta("TSM 86", ids.r, 5, "2026-06-05", 270_000); // a 10.000 km del tacógrafo de ese día
  // El GBA 5926: su cubierta es de enero y el GTP 4326 no tiene ninguna lectura anterior (la primera es de marzo).
  await cubierta("TSM 90", ids.r2, 1, "2026-01-05", 100_000);
  await base.db.prepare("INSERT INTO fuel_logs (truck_id, odometer_km, liters, logged_at) VALUES (?, 120000, 200, '2026-03-01 10:00:00')").bind(ids.t2).run();
  // El GBA 6633: solo tiene una cubierta cargada con km 0, así que no hay km de entrada que sirva y se usa la lectura posterior.
  ids.t3 = await camion("GTP 4384", "camion", 140_000);
  ids.r3 = await camion("GBA 6633", "remolque", 0);
  await cubierta("TSM 95", ids.r3, 1, "2026-01-05", 0);
  await base.db.prepare("INSERT INTO fuel_logs (truck_id, odometer_km, liters, logged_at) VALUES (?, 130000, 200, '2026-03-01 10:00:00')").bind(ids.t3).run();
  // El caso real del GBA 8757: cubiertas de setiembre de 2025 con km 223.000 y la primera lectura del GTP 4383 es MESES después.
  ids.t4 = await camion("GTP 4383", "camion", 400_000);
  ids.r4 = await camion("GBA 8757", "remolque", 0);
  await cubierta("TSM 101", ids.r4, 1, "2025-09-17", 223_000);
  await cubierta("TSM 102", ids.r4, 2, "2025-09-17", 223_000);
  await cubierta("TSM 103", ids.r4, 3, "2025-09-17", 223_000);
  await cubierta("TSM 104", ids.r4, 4, "2025-09-17", 223_000);
  await base.db.prepare("INSERT INTO fuel_logs (truck_id, odometer_km, liters, logged_at) VALUES (?, 330323, 200, '2026-03-01 10:00:00')").bind(ids.t4).run();
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("scripts/equipos-carga-inicial.sql", () => {
  let informe: Record<string, any[]>;

  it("carga los equipos con la fecha de la cubierta más vieja y el tacógrafo REAL del tractor ese día (no el km de la cubierta)", async () => {
    informe = await correrScript();
    const enganches = await listarEnganches(base.db);
    const e = enganches.find((x) => x.remolque_id === ids.r)!;
    expect(e).toMatchObject({ tractor_id: ids.t, desde: "2026-03-10", km_tractor_desde: 250_000, km_equipo_desde: 250_000, hasta: null });
    // Con las dos cubiertas en km 0 el contador igual arranca en 250.000, no en cero.
  });

  it("sin lecturas a 15 días o menos usa el km de entrada más chico de las cubiertas (>0 y <= odómetro de hoy), no la lectura de meses después", async () => {
    const enganches = await listarEnganches(base.db);
    // GBA 5926: la lectura del GTP 4326 es 55 días después; la cubierta entró a 100.000.
    expect(enganches.find((x) => x.remolque_id === ids.r2)).toMatchObject({ tractor_id: ids.t2, desde: "2026-01-05", km_tractor_desde: 100_000, km_equipo_desde: 100_000 });
    // GBA 8757: el contador arranca en 223.000 (no en 330.323).
    expect(enganches.find((x) => x.remolque_id === ids.r4)).toMatchObject({ tractor_id: ids.t4, desde: "2025-09-17", km_tractor_desde: 223_000 });
  });

  it("si ninguna cubierta sirve de base (solo km 0), cae a la lectura posterior y lo avisa", async () => {
    const enganches = await listarEnganches(base.db);
    expect(enganches.find((x) => x.remolque_id === ids.r3)).toMatchObject({ tractor_id: ids.t3, km_tractor_desde: 130_000 });
    const cargados = informe["EQUIPOS CARGADOS"];
    expect(cargados).toHaveLength(4);
    expect(cargados.find((f) => f.remolque === "GBA 5708")?.fuente).toMatch(/^ok/);
    expect(cargados.find((f) => f.remolque === "gba 5926")?.fuente).toMatch(/AVISO.*km de entrada más chico/);
    expect(cargados.find((f) => f.remolque === "GBA 6633")?.fuente).toMatch(/AVISO.*POSTERIOR/);
  });

  it("la regla de 'a más de 5.000 km' no marca cuando no hay lectura del tractor a 15 días o menos (GBA 8757 y GBA 5926)", () => {
    const lista = informe["PARA REVISAR CON RAÚL"];
    expect(lista.filter((f) => f.matricula === "GBA 8757")).toEqual([]);
    expect(lista.filter((f) => f.matricula === "gba 5926")).toEqual([]);
    // la de km 0 sigue marcándose aunque no haya lectura cerca
    expect(lista.filter((f) => f.matricula === "GBA 6633").map((f) => f.codigo)).toEqual(["TSM 95"]);
  });

  it("lista los equipos que no se pudieron cargar y por qué (los otros cuatro de la lista no existen en esta base)", () => {
    const no = informe["EQUIPOS QUE NO SE CARGARON"];
    expect(no.map((f) => f.remolque).sort()).toEqual(["GBA4668", "GBA5365", "GBA6865", "GBA8469"]);
    expect(no.every((f) => /no existe/.test(f.motivo))).toBe(true);
  });

  it("deja para revisar las de km 0, la mayor al odómetro y la lejana; la que está bien no se marca; ninguna cubierta se modificó", async () => {
    const lista = informe["PARA REVISAR CON RAÚL"].filter((f) => f.matricula === "GBA 5708");
    expect(lista.map((f) => [f.codigo, f.posicion, f.km_cargado])).toEqual([
      ["TSM 82", 1, 0],
      ["TSM 83", 2, 0],
      ["TSM 85", 4, 400_000],
      ["TSM 86", 5, 270_000],
    ]);
    expect(lista[0]).toMatchObject({ km_sugerido: 250_000, motivo: "Cargada con km 0" });
    expect(lista[2].motivo).toMatch(/mayor al odómetro actual/);
    expect(lista[3].motivo).toMatch(/más de 5\.000 km/);
    // El km cargado de las cubiertas sigue siendo el que puso Raúl.
    const ct = await base.db.prepare("SELECT c.codigo, t.km_desde FROM cubierta_tramos t JOIN cubiertas c ON c.id = t.cubierta_id WHERE t.truck_id = ? ORDER BY c.codigo").bind(ids.r).all<any>();
    expect(ct.results!.map((f) => [f.codigo, f.km_desde])).toEqual([["TSM 82", 0], ["TSM 83", 0], ["TSM 84", 280_500], ["TSM 85", 400_000], ["TSM 86", 270_000]]);
  });

  it("la cubierta bien cargada suma lo que avanzó el tractor, y la pantalla recibe la marca 'revisar km' sólo en las marcadas", async () => {
    const todas = await listarCubiertas(base.db, { truck_id: ids.r });
    const por = (c: string) => todas.find((x) => x.codigo === c)!;
    expect(por("TSM 84").km_recorridos).toBe(39_500); // el contador de hoy es 320.000 (el tractor) − 280.500
    expect(por("TSM 84").revisar_km ?? null).toBeNull();
    expect(por("TSM 82").revisar_km).toMatchObject({ km_sugerido: 250_000, motivo: "Cargada con km 0" });
    expect(por("TSM 85").revisar_km).toBeTruthy();
  });

  it("correrlo otra vez no duplica ni vuelve a marcar nada (y no pisa lo que Raúl ya corrigió)", async () => {
    const tramo = (await base.db.prepare("SELECT t.id FROM cubierta_tramos t JOIN cubiertas c ON c.id = t.cubierta_id WHERE c.codigo = 'TSM 82'").first<{ id: number }>())!.id;
    await base.db.prepare("DELETE FROM tramos_a_revisar WHERE tramo_id = ?").bind(tramo).run(); // lo que hace la pantalla al corregir
    const otra = await correrScript();
    expect(otra["EQUIPOS CARGADOS"] ?? []).toHaveLength(0);
    expect((await listarEnganches(base.db)).filter((x) => x.remolque_id === ids.r)).toHaveLength(1);
    const pendientes = (await base.db.prepare("SELECT COUNT(*) AS n FROM tramos_a_revisar").first<{ n: number }>())!.n;
    expect(pendientes).toBeGreaterThan(0);
    expect((await base.db.prepare("SELECT 1 FROM tramos_a_revisar WHERE tramo_id = ?").bind(tramo).first())).toBeNull();
    // las tablas de trabajo no quedan
    expect(await base.db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '\\_equipos%' ESCAPE '\\'").first()).toBeNull();
  });
});
