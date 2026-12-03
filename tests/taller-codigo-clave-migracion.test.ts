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
  // Las 6 de producción (sólo número, sin "TSM") y las raras: una de la prueba, con ceros, con guion, de otra letra, sin código.
  for (const c of ["82", "83", "24", "25", "26", "27"]) await insertar(c);
  await insertar("PRUEBA-CARRERA-153615");
  await insertar("tsm 07");
  await insertar("TSM-030");
  await insertar("N-5");
  await insertar("A1B2");
  await insertar("009");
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
  it("sólo agrega las columnas codigo_clave y precio_usd y el índice de la clave; el índice viejo de codigo sigue", async () => {
    const ahora = await indices();
    expect(ahora.filter((i) => !indicesAntes.includes(i))).toEqual(["idx_cubiertas_codigo_clave"]);
    expect(indicesAntes.filter((i) => !ahora.includes(i))).toEqual([]);
    expect(ahora).toContain("idx_cubiertas_codigo");
    const columnas = ((await db.prepare("PRAGMA table_info(cubiertas)").all<{ name: string }>()).results ?? []).map((c) => c.name);
    expect(columnas).toEqual(expect.arrayContaining(["codigo_clave", "precio_usd"]));
    const delModelo = ((await db.prepare("PRAGMA table_info(cubierta_modelos)").all<{ name: string }>()).results ?? []).map((c) => c.name);
    expect(delModelo).toContain("precio_usd");
  });

  it("no toca ninguna otra tabla ni ninguna otra columna de cubiertas, salvo el código de las que eran sólo número", async () => {
    const despues = await foto();
    expect(Object.keys(despues)).toEqual(Object.keys(antes));
    for (const t of Object.keys(antes)) {
      if (t === "cubiertas") continue;
      if (t === "cubierta_modelos") {
        // Gana la columna precio_usd (sin precio: los precios no se cargan en la migración); lo demás, igual.
        const sinPrecio = (despues[t] as Record<string, unknown>[]).map(({ precio_usd, ...resto }) => (expect(precio_usd).toBeNull(), resto));
        expect(sinPrecio, t).toEqual(antes[t]);
        continue;
      }
      expect(despues[t], t).toEqual(antes[t]);
    }
    const sinNuevas = (despues.cubiertas as Record<string, unknown>[]).map(({ codigo_clave: _c, precio_usd: _p, codigo: _k, ...resto }) => resto);
    const sinCodigo = (antes.cubiertas as Record<string, unknown>[]).map(({ codigo: _k, ...resto }) => resto);
    expect(sinNuevas).toEqual(sinCodigo);
  });

  it("deja las de producción como «TSM 82»… con su clave, y las otras como estaban, con su clave", async () => {
    const { results } = await db.prepare("SELECT codigo, codigo_clave, precio_usd FROM cubiertas ORDER BY id").all<any>();
    expect(results).toEqual([
      { codigo: "TSM 82", codigo_clave: "82", precio_usd: null },
      { codigo: "TSM 83", codigo_clave: "83", precio_usd: null },
      { codigo: "TSM 24", codigo_clave: "24", precio_usd: null },
      { codigo: "TSM 25", codigo_clave: "25", precio_usd: null },
      { codigo: "TSM 26", codigo_clave: "26", precio_usd: null },
      { codigo: "TSM 27", codigo_clave: "27", precio_usd: null },
      { codigo: "PRUEBA-CARRERA-153615", codigo_clave: "PRUEBACARRERA153615", precio_usd: null },
      { codigo: "TSM 07", codigo_clave: "7", precio_usd: null },
      { codigo: "TSM 030", codigo_clave: "30", precio_usd: null },
      { codigo: "N-5", codigo_clave: "N5", precio_usd: null },
      { codigo: "A1B2", codigo_clave: "A1B2", precio_usd: null },
      { codigo: "TSM 009", codigo_clave: "9", precio_usd: null },
      { codigo: null, codigo_clave: null, precio_usd: null },
      { codigo: null, codigo_clave: null, precio_usd: null },
    ]);
  });

  it("la clave es única donde existe; las que no tienen no chocan entre sí", async () => {
    const insertar = (codigo: string | null, clave: string | null) =>
      db.prepare("INSERT INTO cubiertas (codigo, codigo_clave, modelo_id, estado) VALUES (?, ?, 1, 'stock_nueva')").bind(codigo, clave).run();
    await expect(insertar("OTRA 24", "24")).rejects.toThrow(/UNIQUE|constraint/i);
    await insertar(null, null);
    await insertar("TSM 08", "TSM8");
  });
});

describe("si dos cubiertas existentes chocan en la clave", () => {
  it("la migración falla entera y no cambia ningún código", async () => {
    const otra = await baseReal("0062_taller_cubiertas.sql");
    try {
      const insertar = (codigo: string) => otra.db.prepare("INSERT INTO cubiertas (codigo, modelo_id, estado) VALUES (?, 1, 'stock_nueva')").bind(codigo).run();
      await insertar("82");
      await insertar("TSM 082");
      await insertar("90");
      const codigos = async () => ((await otra.db.prepare("SELECT codigo FROM cubiertas ORDER BY id").all<{ codigo: string }>()).results ?? []).map((c) => c.codigo);
      await expect(aplicar(otra.db, "0063_codigo_clave_cubiertas.sql")).rejects.toThrow(/UNIQUE|constraint/i);
      // La comprobación (el índice único de la clave) está ANTES de reescribir ningún código: los códigos quedan como estaban.
      expect(await codigos()).toEqual(["82", "TSM 082", "90"]);
    } finally {
      await otra.cerrar();
    }
  }, 180_000);
});
