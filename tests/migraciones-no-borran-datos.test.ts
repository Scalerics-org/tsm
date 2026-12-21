import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guardián de migrations/ (auditoría 16/12, hallazgo 5).
 *
 * Una migración que hace `DELETE FROM` o `DROP TABLE` sobre una tabla con datos es una bomba de tiempo: hoy no corre porque ya figura
 * en `d1_migrations`, pero si esa tabla pierde filas (mudanza de cuenta, tabla rehecha a mano) el próximo `migrations apply` borra
 * producción. Los datos de ejemplo van en `scripts/seed-local.sql`, nunca acá.
 *
 * Se permite sin más borrar una tabla que la MISMA migración acaba de crear (el resguardo temporal de un rehacer-tabla). Todo lo demás
 * tiene que estar en la lista de abajo, con el motivo. (La 0004 borra y vuelve a crear trips y compañía en el mismo archivo, así que\n * entra en la regla de las tablas que ella misma crea.)
 */

const CARPETA = path.resolve(__dirname, "../migrations");

/** Excepciones conocidas: `archivo` → tablas que puede borrar, con por qué. Una excepción nueva se discute, no se agrega por apuro. */
const EXCEPCIONES: Record<string, { tablas: string[]; porque: string }> = {
  "0004_model_v2.sql": {
    tablas: ["trip_positions", "cargos"],
    porque: "Rehace el modelo de viajes cuando el sistema todavía no tenía datos reales (sólo el seed de ejemplo): saca dos tablas que dejaron de usarse. Anterior a producción.",
  },
  "0024_limpiar_clientes.sql": {
    tablas: ["libreta"],
    porque: "Borra cinco destinatarios puntuales por nombre (WHERE nombre IN …) que el cliente pidió sacar de la libreta.",
  },
  "0025_limpiar_lugares_carga.sql": {
    tablas: ["libreta"],
    porque: "Borra cuatro lugares de carga puntuales por nombre que el cliente pidió sacar de la libreta.",
  },
  "0026_manassi.sql": {
    tablas: ["trip_templates"],
    porque: "Borra la plantilla 'Salus Minas' por nombre, reemplazada por las de Manassi.",
  },
  "0049_rol_lector.sql": {
    tablas: ["users"],
    porque: "SQLite no deja cambiar un CHECK: rehace users (resguarda las filas y las repone, con sus FK, en la misma migración).",
  },
  "0061_rol_mecanico.sql": {
    tablas: ["users"],
    porque: "Igual que la 0049: rehace users para sumar el rol mecánico. Resguarda y repone las filas y las 10 columnas que apuntan a users.",
  },
};

const sinComentarios = (sql: string) =>
  sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");

const nombre = (t: string) => t.replace(/["`\[\]]/g, "").toLowerCase();

/** Las tablas sobre las que una migración hace DELETE FROM o DROP TABLE, menos las que ella misma creó. */
export function borradosDe(sql: string): string[] {
  const limpio = sinComentarios(sql);
  const creadas = new Set([...limpio.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w"`\[\]]+)/gi)].map((m) => nombre(m[1])));
  const borradas = [
    ...[...limpio.matchAll(/DELETE\s+FROM\s+([\w"`\[\]]+)/gi)].map((m) => nombre(m[1])),
    ...[...limpio.matchAll(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([\w"`\[\]]+)/gi)].map((m) => nombre(m[1])),
  ];
  return [...new Set(borradas)].filter((t) => !creadas.has(t) && t !== "sqlite_sequence");
}

const archivos = readdirSync(CARPETA).filter((f) => f.endsWith(".sql")).sort();

describe("migrations/ no borra datos", () => {
  it("hay migraciones que mirar", () => {
    expect(archivos.length).toBeGreaterThan(70);
  });

  for (const f of archivos) {
    it(`${f} no tiene DELETE FROM ni DROP TABLE sobre tablas con datos (salvo excepciones explícitas)`, () => {
      const borradas = borradosDe(readFileSync(path.join(CARPETA, f), "utf8"));
      const permitidas = new Set(EXCEPCIONES[f]?.tablas ?? []);
      const sobran = borradas.filter((t) => !permitidas.has(t));
      expect(sobran, `${f} borra ${sobran.join(", ")}: los datos de ejemplo van en scripts/seed-local.sql`).toEqual([]);
    });
  }

  it("cada excepción sigue siendo necesaria (si la migración ya no borra esa tabla, se saca de la lista)", () => {
    for (const [f, e] of Object.entries(EXCEPCIONES)) {
      expect(archivos, `la excepción ${f} ya no existe`).toContain(f);
      const borradas = new Set(borradosDe(readFileSync(path.join(CARPETA, f), "utf8")));
      for (const t of e.tablas) expect(borradas.has(t), `${f} ya no borra ${t}: sacá la excepción`).toBe(true);
      expect(e.porque.length).toBeGreaterThan(20);
    }
  });

  it("los cuatro seeds que se mudaron quedaron sin DELETE ni DROP", () => {
    for (const f of ["0002_seed.sql", "0005_seed_v2.sql", "0007_seed_real.sql", "0011_seed_libreta.sql"]) {
      expect(borradosDe(readFileSync(path.join(CARPETA, f), "utf8"))).toEqual([]);
    }
  });

  it("el detector ve un DELETE FROM de una tabla real, aunque esté en minúsculas o entre comillas", () => {
    expect(borradosDe("delete from trips;")).toEqual(["trips"]);
    expect(borradosDe('DROP TABLE IF EXISTS "users";')).toEqual(["users"]);
    expect(borradosDe("-- DELETE FROM trips;\nSELECT 1;")).toEqual([]);
    expect(borradosDe("CREATE TABLE _tmp (a); INSERT INTO _tmp SELECT 1; DROP TABLE _tmp;")).toEqual([]);
  });
});
