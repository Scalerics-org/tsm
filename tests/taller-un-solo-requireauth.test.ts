import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * SCAL-299: `requireAuth` corría 5 veces por pedido al Taller (cada una de las 5 sub-apps montadas en /taller tenía su
 * `use("*", requireAuth)` y hono las copia todas). Cada vuelta verifica el JWT y hace un SELECT del usuario. Ahora hay UNO solo,
 * en api/app.ts. Este test cuenta cuántas veces se resuelve el usuario por pedido.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids: Record<string, number> = {};
let lecturasDeUsuario = 0;

/** La D1 de verdad, envuelta para contar los SELECT de `users` por id (lo que hace usuarioDeOficina). */
function contando(db: D1Database): D1Database {
  return new Proxy(db, {
    get(objetivo, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          if (/from\s+users\s+where\s+id\s*=\s*\?/i.test(sql)) lecturasDeUsuario++;
          return objetivo.prepare(sql);
        };
      }
      const v = (objetivo as never)[prop];
      return typeof v === "function" ? v.bind(objetivo) : v;
    },
  });
}

beforeAll(async () => {
  base = await baseReal();
  for (const rol of ["mecanico", "encargado", "lector", "admin"]) {
    ids[rol] = (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(`${rol}@u.test`, rol, rol).run()).meta.last_row_id as number;
  }
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

async function pedir(metodo: string, url: string, rol: string, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as never, SECRET);
  lecturasDeUsuario = 0;
  const res = await app.request(
    `/api${url}`,
    { method: metodo, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json) },
    { DB: contando(base.db), JWT_SECRET: SECRET } as never,
  );
  await res.text();
  return { status: res.status, lecturas: lecturasDeUsuario };
}

describe("el usuario se resuelve UNA vez por pedido al Taller", () => {
  it.each([
    "/taller/modelos",
    "/taller/equipos",
    "/taller/baterias",
    "/taller/repuestos",
    "/taller/mecanicos",
  ])("GET %s", async (ruta) => {
    const r = await pedir("GET", ruta, "mecanico");
    expect(r.status).toBe(200);
    expect(r.lecturas).toBe(1);
  });

  it("una escritura también", async () => {
    const r = await pedir("POST", "/taller/mecanicos", "mecanico", { nombre: "Uno" });
    expect([200, 201]).toContain(r.status);
    expect(r.lecturas).toBe(1);
  });

  it("y un pedido a una ruta que no es del Taller sigue resolviéndolo una vez (cada sub-app conserva su auth)", async () => {
    const r = await pedir("GET", "/providers", "admin");
    expect(r.lecturas).toBe(1);
  });
});

describe("los permisos no cambian con el middleware único", () => {
  it("el lector mira el Taller y no escribe", async () => {
    expect((await pedir("GET", "/taller/baterias", "lector")).status).toBe(200);
    expect((await pedir("POST", "/taller/mecanicos", "lector", { nombre: "X" })).status).toBe(403);
  });

  it("el mecánico escribe en el Taller y no entra a lo que no es suyo (usuarios, facturación)", async () => {
    expect((await pedir("POST", "/taller/mecanicos", "mecanico", { nombre: "Dos" })).status).toBeLessThan(300);
    expect((await pedir("GET", "/users", "mecanico")).status).toBe(403);
    expect((await pedir("GET", "/facturacion/resumen", "mecanico")).status).toBe(403);
  });

  it("el encargado entra al Taller; el costo-mantenimiento (precios) sigue siendo del admin", async () => {
    expect((await pedir("GET", "/taller/baterias", "encargado")).status).toBe(200);
    expect((await pedir("GET", "/taller/costo-mantenimiento", "encargado")).status).toBe(403);
  });
});
