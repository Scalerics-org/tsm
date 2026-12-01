import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aplicar, baseReal } from "./helpers/d1-real";

/**
 * La migración 0063 (codigo_clave en cubiertas) contra una D1 de verdad: se arma la base hasta la 0062 con cubiertas ya
 * cargadas, se saca una foto de TODAS las tablas, se aplica la 0063 y se comprueba que cambió lo que dice y nada más.
 */

let base: Awaited<ReturnType<typeof baseReal>>;
let db: D1Database;
let antes: Record<string, unknown[]>;
let indicesAntes: string[];

const tablas = async () =>
  ((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all<{ name: string }>()).results ?? []).map((t) => t.name);
const indices = async () =>
  ((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<{ name: string }>()).results ?? []).map((i) => i.name);
const foto = async (): Promise<Record<string, unknown[]>> => {
  const salida: Record<string, unknown[]> = {};
  for (const t of await tablas()) salida[t] = (await db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()).results ?? [];
  return salida;
};

beforeAll(async () => {
  base = await baseReal("0062_taller_cubiertas.sql");
  db = base.db;
  const insertar = (codigo: string | null) => db.prepare("INSERT INTO cubiertas (codigo, modelo_id, estado) VALUES (?, 1, 'stock_nueva')").bind(codigo).run();
  await insertar("PRUEBA-CARRERA-153615");
  await insertar("tsm 07");
  await insertar("1001");
  await insertar(null);
  await insertar(null);
  antes = await foto();
  indicesAntes = await indices();
  await aplicar(db, "0063_codigo_clave_cubiertas.sql");
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("la migración 0063", () => {
  it("sólo agrega la columna codigo_clave y su índice; el índice viejo de codigo sigue", async () => {
    const ahora = await indices();
    expect(ahora.filter((i) => !indicesAntes.includes(i))).toEqual(["idx_cubiertas_codigo_clave"]);
    expect(indicesAntes.filter((i) => !ahora.includes(i))).toEqual([]);
    expect(ahora).toContain("idx_cubiertas_codigo");
    const columnas = ((await db.prepare("PRAGMA table_info(cubiertas)").all<{ name: string }>()).results ?? []).map((c) => c.name);
    expect(columnas).toContain("codigo_clave");
  });

  it("no toca ninguna otra tabla ni ninguna otra columna de cubiertas", async () => {
    const despues = await foto();
    expect(Object.keys(despues)).toEqual(Object.keys(antes));
    for (const t of Object.keys(antes)) {
      if (t === "cubiertas") continue;
      expect(despues[t], t).toEqual(antes[t]);
    }
    const sinClave = (despues.cubiertas as Record<string, unknown>[]).map(({ codigo_clave: _c, ...resto }) => resto);
    expect(sinClave).toEqual(antes.cubiertas);
  });

  it("rellena la clave de las que ya existían (mayúsculas, sin espacios ni guiones) y deja en NULL las sin código", async () => {
    const { results } = await db.prepare("SELECT codigo, codigo_clave FROM cubiertas ORDER BY id").all<any>();
    expect(results).toEqual([
      { codigo: "PRUEBA-CARRERA-153615", codigo_clave: "PRUEBACARRERA153615" },
      { codigo: "tsm 07", codigo_clave: "TSM07" },
      { codigo: "1001", codigo_clave: "1001" },
      { codigo: null, codigo_clave: null },
      { codigo: null, codigo_clave: null },
    ]);
  });

  it("la clave es única donde existe; las que no tienen no chocan entre sí", async () => {
    const insertar = (codigo: string | null, clave: string | null) =>
      db.prepare("INSERT INTO cubiertas (codigo, codigo_clave, modelo_id, estado) VALUES (?, ?, 1, 'stock_nueva')").bind(codigo, clave).run();
    await expect(insertar("OTRA 1001", "1001")).rejects.toThrow(/UNIQUE|constraint/i);
    await insertar(null, null);
    await insertar("TSM 08", "TSM8");
  });
});
