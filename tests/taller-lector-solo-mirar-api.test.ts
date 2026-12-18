import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { lectorPuede } from "../api/lib/permisos-lector";
import { puedeEscribirTaller, puedeVerTaller } from "../shared/taller/permisos";
import { etiquetaParaElRecorrido } from "../shared/taller/service-cubiertas";
import { baseReal } from "./helpers/d1-real";

/**
 * El lector (Aníbal) ve el Taller entero, sólo para mirar (decisión de Gonzalo del 4/12/2026): cada GET del Taller le contesta 200 y
 * cada escritura 403. Contra una D1 de verdad, y recorriendo TODAS las rutas del Taller que tiene la app: si mañana alguien suma
 * una ruta, este test falla hasta que se decida a mano si el lector la ve o no (y en cuál de las dos listas va).
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, lector: 0, encargado: 0, mecanico: 0, cubierta: 0, insumo: 0, service: 0 };
type Rol = "lector" | "encargado" | "mecanico";

// Las lecturas del Taller: el lector las ve. `:id` se reemplaza por un id que existe.
const LECTURAS = [
  "/taller/modelos",
  "/taller/cubiertas",
  "/taller/cubiertas/:cubierta",
  "/taller/equipos",
  "/taller/equipos/odometro/:camion",
  "/taller/baterias",
  "/taller/repuestos",
  "/taller/mecanicos",
  "/taller/insumos",
  "/taller/insumos/:insumo/movimientos",
  "/taller/asignaciones",
  "/taller/camiones/:camion/insumos",
  "/taller/services",
  "/taller/services/:service",
  "/taller/costo-mantenimiento",
];

// Lecturas que sólo existen para quien ve precios: el encargado no las recibe (403) en lugar de recibirlas sin el precio.
const SOLO_CON_PRECIOS = ["/taller/costo-mantenimiento"];

// Las escrituras del Taller: el lector recibe 403 en todas.
const ESCRITURAS: [string, string][] = [
  ["POST", "/taller/modelos"],
  ["PATCH", "/taller/modelos/:id"],
  ["POST", "/taller/cubiertas/compras"],
  ["POST", "/taller/cubiertas/poner"],
  ["POST", "/taller/cubiertas/varias"],
  ["POST", "/taller/cubiertas/mover"],
  ["POST", "/taller/cubiertas/sacar"],
  ["POST", "/taller/cubiertas/baja"],
  ["POST", "/taller/cubiertas/rotar"],
  ["POST", "/taller/cubiertas/:id/balanceos"],
  ["PATCH", "/taller/cubiertas/:id"],
  ["DELETE", "/taller/cubiertas/:id"],
  ["PATCH", "/taller/cubiertas/:id/tramos/:tramoId"],
  ["DELETE", "/taller/cubiertas/:id/carga"],
  ["POST", "/taller/equipos/enganchar"],
  ["POST", "/taller/equipos/desenganchar"],
  ["POST", "/taller/baterias/modelos"],
  ["POST", "/taller/baterias"],
  ["POST", "/taller/baterias/poner"],
  ["POST", "/taller/baterias/ya-puesta"],
  ["POST", "/taller/baterias/sacar"],
  ["POST", "/taller/baterias/baja"],
  ["POST", "/taller/baterias/cantidad"],
  ["POST", "/taller/repuestos"],
  ["POST", "/taller/repuestos/movimiento"],
  ["POST", "/taller/repuestos/editar"],
  ["POST", "/taller/mecanicos"],
  ["PATCH", "/taller/mecanicos/:id"],
  ["POST", "/taller/insumos"],
  ["PATCH", "/taller/insumos/:id"],
  ["POST", "/taller/insumos/:id/movimientos"],
  ["POST", "/taller/insumos/:id/pasar"],
  ["PUT", "/taller/camiones/:id/insumos"],
  ["PUT", "/taller/insumos/:id/camiones"],
  ["POST", "/taller/services"],
  ["PATCH", "/taller/services/:id"],
  ["DELETE", "/taller/services/:id"],
];

const concreta = (ruta: string) =>
  ruta
    .replace(":cubierta", String(ids.cubierta))
    .replace(":insumo", String(ids.insumo))
    .replace(":camion", String(ids.camion))
    .replace(":service", String(ids.service))
    .replace(":id", "1")
    .replace(":tramoId", "1");

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  const texto = await res.text();
  return { status: res.status, texto, body: (() => { try { return JSON.parse(texto); } catch { return null; } })() as any };
}

async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  const t = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('LEC 0001', '', '', 0, 'CAMION CHICO', 0, 10000, 0, 'disponible', 'camion')")
    .run();
  ids.camion = t.meta.last_row_id as number;
  ids.lector = await usuario("l@lec.test", "lector");
  ids.encargado = await usuario("e@lec.test", "encargado");
  ids.mecanico = await usuario("m@lec.test", "mecanico");

  // Lo carga Raúl: una cubierta con precio, un insumo y un service.
  const compra = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-11-02", codigos: ["LEC1"], precio_usd: 320 });
  expect(compra.status).toBe(201);
  ids.cubierta = ((await api("GET", "/taller/cubiertas", "mecanico")).body.data as any[]).find((c) => c.codigo === "LEC 1").id;
  const insumo = await api("POST", "/taller/insumos", "mecanico", { tipo: "aceite_motor", marca: "Mann", modelo: "W 1" });
  expect([200, 201]).toContain(insumo.status);
  ids.insumo = insumo.body.data.id;
  const service = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-04", km: 10000, tipos: ["A"] });
  expect(service.status).toBe(201);
  ids.service = service.body.data.id;
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("el lector mira el Taller entero", () => {
  it.each(LECTURAS)("GET %s le contesta 200", async (ruta) => {
    const r = await api("GET", concreta(ruta), "lector");
    expect(r.status, ruta).toBe(200);
  });

  it("ve el precio de las cubiertas, de cada una y de los modelos", async () => {
    const lista = (await api("GET", "/taller/cubiertas", "lector")).body.data as any[];
    expect(lista.find((c) => c.id === ids.cubierta).precio_usd).toBe(320);
    expect((await api("GET", `/taller/cubiertas/${ids.cubierta}`, "lector")).body.data.precio_usd).toBe(320);
    expect(((await api("GET", "/taller/modelos", "lector")).body.data as any[])[0]).toHaveProperty("precio_usd");
  });

  it("el encargado sigue sin recibir el precio en ninguna de esas lecturas", async () => {
    for (const ruta of LECTURAS.filter((r) => !SOLO_CON_PRECIOS.includes(r))) {
      const r = await api("GET", concreta(ruta), "encargado");
      expect(r.status, ruta).toBe(200);
      expect(r.texto, ruta).not.toContain("precio");
    }
  });

  it("y las lecturas que son sólo de precios (el costo de mantenimiento) le dan 403 al encargado, sin datos", async () => {
    for (const ruta of SOLO_CON_PRECIOS) {
      const r = await api("GET", concreta(ruta), "encargado");
      expect(r.status, ruta).toBe(403);
      expect(r.texto, ruta).not.toContain("usd");
    }
  });
});

describe("el lector no escribe nada en el Taller", () => {
  it.each(ESCRITURAS)("%s %s le contesta 403", async (metodo, ruta) => {
    const r = await api(metodo, concreta(ruta), "lector", {});
    expect(r.status, `${metodo} ${ruta}`).toBe(403);
  });

  it("no quedó nada escrito: el precio, las cubiertas y los services siguen como estaban", async () => {
    const cuantos = async (t: string) => (await base.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())!.n;
    const antes = { c: await cuantos("cubiertas"), s: await cuantos("taller_services"), m: await cuantos("cubierta_modelos"), i: await cuantos("insumos") };
    for (const [metodo, ruta] of ESCRITURAS) await api(metodo, concreta(ruta), "lector", { nombre: "X", modelo_id: 1, codigos: ["ZZZ"], truck_id: ids.camion, fecha: "2026-12-04", km: 1, precio_usd: 1 });
    expect({ c: await cuantos("cubiertas"), s: await cuantos("taller_services"), m: await cuantos("cubierta_modelos"), i: await cuantos("insumos") }).toEqual(antes);
    const precio = await base.db.prepare("SELECT precio_usd AS p FROM cubiertas WHERE id = ?").bind(ids.cubierta).first<{ p: number }>();
    expect(precio!.p).toBe(320);
  });

  it("la lista blanca del lector no tiene ninguna escritura del Taller, y tiene cada lectura", () => {
    for (const [metodo, ruta] of ESCRITURAS) expect(lectorPuede(metodo, `/api${concreta(ruta)}`), `${metodo} ${ruta}`).toBe(false);
    for (const ruta of LECTURAS) expect(lectorPuede("GET", `/api${concreta(ruta)}`), ruta).toBe(true);
  });
});

describe("no hay rutas del Taller que este test no conozca", () => {
  it("cada ruta /taller de la app está en LECTURAS o en ESCRITURAS", () => {
    const conocidas = new Set([...LECTURAS.map((r) => `GET ${r.replace(/:cubierta|:insumo|:camion|:service/g, ":id")}`), ...ESCRITURAS.map(([m, r]) => `${m} ${r}`)]);
    // Hono lista una entrada por cada manejador (el de `requireRole` y el de la ruta): se cuentan una sola vez.
    const delApp = [
      ...new Set(
        app.routes
          .filter((r) => r.path.startsWith("/api/taller/") && ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(r.method))
          .map((r) => `${r.method} ${r.path.replace("/api", "")}`),
      ),
    ];
    expect(delApp.length).toBe(LECTURAS.length + ESCRITURAS.length);
    for (const ruta of delApp) expect(conocidas, ruta).toContain(ruta);
  });
});

describe("quién escribe y quién mira, en una sola función", () => {
  it("escriben admin, encargado y mecánico; el lector sólo mira; el chofer no entra", () => {
    for (const rol of ["admin", "encargado", "mecanico"]) {
      expect(puedeEscribirTaller(rol)).toBe(true);
      expect(puedeVerTaller(rol)).toBe(true);
    }
    expect(puedeEscribirTaller("lector")).toBe(false);
    expect(puedeVerTaller("lector")).toBe(true);
    expect(puedeEscribirTaller("chofer")).toBe(false);
    expect(puedeVerTaller("chofer")).toBe(false);
    expect(puedeVerTaller(undefined)).toBe(false);
  });
});

describe("el recorrido dice de qué service salió la cubierta, también si no tiene tipos", () => {
  it("con tipos: «A+R del 04/12»; sin tipos: «del 04/12» (nada de «un service»)", () => {
    expect(etiquetaParaElRecorrido(["A", "R"], "2026-12-04")).toBe("A+R del 04/12");
    expect(etiquetaParaElRecorrido([], "2026-12-04")).toBe("del 04/12");
  });
});
