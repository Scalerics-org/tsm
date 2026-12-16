import { describe, expect, it } from "vitest";
import { app } from "../api/app";

/**
 * Un pedido SIN token a una ruta de cada sub-app tiene que dar 401. Toda la autenticación de la API cuelga de un middleware con
 * comodín (`use("*", requireAuth)`), y hono tuvo un advisory (GHSA-h7mg-cq63-vhpq) en el que ese tipo de middleware se salteaba
 * con ciertos conjuntos de rutas y con un salto de línea codificado en el path. Este test es lo que lo habría notado.
 */

const ENV = { JWT_SECRET: "test-secret-tsm", DB: {} } as never;

/** Una ruta de GET de cada sub-app (no hace falta que exista el recurso: la autenticación va antes). */
const RUTAS = [
  "/trips",
  "/photos/1",
  "/push/clave",
  "/providers",
  "/templates",
  "/libreta",
  "/departamentos",
  "/fuel",
  "/drivers",
  "/trucks",
  "/users",
  "/reports/vencimientos",
  "/lecturas/pendiente",
  "/facturacion/resumen",
  "/frio/estado",
  "/taller/modelos",
  "/taller/equipos",
  "/taller/baterias",
  "/taller/repuestos",
  "/taller/mecanicos",
  "/auth/me",
];

const pedir = (ruta: string) => app.request(`/api${ruta}`, { method: "GET" }, ENV);

describe("sin token: 401 en cada sub-app", () => {
  it.each(RUTAS)("GET %s", async (ruta) => {
    expect((await pedir(ruta)).status).toBe(401);
  });

  it("con un token que no sirve también da 401", async () => {
    const res = await app.request("/api/taller/modelos", { headers: { authorization: "Bearer cualquier-cosa" } }, ENV);
    expect(res.status).toBe(401);
  });
});

describe("sin token y con un salto de línea codificado en el path", () => {
  it.each(["%0A", "%0D", "%0D%0A"])("el path con %s no se saltea la autenticación", async (cr) => {
    for (const ruta of ["/taller/modelos", "/taller/baterias", "/trips", "/users"]) {
      for (const variante of [`${ruta}${cr}`, `${ruta}/${cr}`, `/taller${cr}/modelos`]) {
        const status = (await pedir(variante)).status;
        // Lo que importa: nunca un 200 ni un 500 (que sería haber pasado la autenticación). 401, o 404 si la ruta no existe.
        expect([401, 404], `${variante} dio ${status}`).toContain(status);
      }
    }
  });

  it("y con un token inválido tampoco pasa", async () => {
    const res = await app.request("/api/taller/modelos%0A", { headers: { authorization: "Bearer x" } }, ENV);
    expect([401, 404]).toContain(res.status);
  });
});
