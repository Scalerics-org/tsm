import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Repuestos contra una D1 de verdad, por la API como la usa Raúl: alta (que suma si ya hay uno igual), entradas y salidas con su
 * matrícula, el stock que no baja de cero, la edición y quién puede qué.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, mecanico: 0, encargado: 0, lector: 0, admin: 0 };
type Rol = "mecanico" | "encargado" | "lector" | "admin";

async function usuario(email: string, role: string) {
  return (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.camion = (
    await base.db
      .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('GTP 4325', '', '', 0, 'CAMION TRACTOR', 0, 1000, 0, 'disponible', 'camion')")
      .run()
  ).meta.last_row_id as number;
  ids.mecanico = await usuario("m@rep.test", "mecanico");
  ids.encargado = await usuario("e@rep.test", "encargado");
  ids.lector = await usuario("l@rep.test", "lector");
  ids.admin = await usuario("a@rep.test", "admin");
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  const texto = await res.text();
  return { status: res.status, texto, body: (texto ? JSON.parse(texto) : null) as any };
}

const lista = async (rol: Rol = "mecanico") => (await api("GET", "/taller/repuestos", rol)).body.data as { repuestos: any[]; movimientos: any[] };
const alta = (rol: Rol, b: object) => api("POST", "/taller/repuestos", rol, b);

describe("alta y suma", () => {
  it("un repuesto nuevo queda con su cantidad y su condición", async () => {
    const r = await alta("mecanico", { nombre: "Bomba de agua", condicion: "nueva", cantidad: 2, obs: "Volvo FH" });
    expect(r.status).toBe(201);
    const { repuestos, movimientos } = await lista();
    expect(repuestos).toMatchObject([{ nombre: "Bomba de agua", condicion: "nueva", obs: "Volvo FH", existencia: 2 }]);
    expect(movimientos).toHaveLength(1);
  });

  it("el mismo nombre (sin mayúsculas ni espacios de más) y la misma condición SUMA en vez de duplicar", async () => {
    const r = await alta("encargado", { nombre: "  bomba   DE agua ", condicion: "nueva", cantidad: 3 });
    expect(r.status).toBe(201);
    const { repuestos } = await lista();
    expect(repuestos).toHaveLength(1);
    expect(repuestos[0]).toMatchObject({ nombre: "Bomba de agua", existencia: 5 });
  });

  it("la misma pieza en otra condición es otro renglón", async () => {
    await alta("mecanico", { nombre: "Bomba de agua", condicion: "usada", cantidad: 1 });
    const { repuestos } = await lista();
    expect(repuestos.map((r) => [r.condicion, r.existencia]).sort()).toEqual([["nueva", 5], ["usada", 1]]);
  });

  it("rechaza lo que no tiene sentido (400)", async () => {
    expect((await alta("mecanico", { nombre: "", condicion: "nueva", cantidad: 1 })).status).toBe(400);
    expect((await alta("mecanico", { nombre: "X", condicion: "rota", cantidad: 1 })).status).toBe(400);
    expect((await alta("mecanico", { nombre: "X", condicion: "nueva", cantidad: 0 })).status).toBe(400);
    expect((await alta("mecanico", { nombre: "X", condicion: "nueva", cantidad: 2.5 })).status).toBe(400);
  });

  it("dos altas a la vez del mismo repuesto nuevo no lo duplican ni pierden unidades", async () => {
    const [a, b] = await Promise.all([
      alta("mecanico", { nombre: "Turbo", condicion: "reparada", cantidad: 1 }),
      alta("admin", { nombre: "TURBO", condicion: "reparada", cantidad: 1 }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const turbos = (await lista()).repuestos.filter((r) => r.nombre.toLowerCase() === "turbo");
    expect(turbos).toHaveLength(1);
    expect(turbos[0].existencia).toBe(2);
  });
});

describe("entradas y salidas", () => {
  const idDe = async (nombre: string, condicion: string) => (await lista()).repuestos.find((r) => r.nombre === nombre && r.condicion === condicion).id as number;

  it("una salida con matrícula y observación la deja en la historia", async () => {
    const id = await idDe("Bomba de agua", "nueva");
    const r = await api("POST", "/taller/repuestos/movimiento", "mecanico", { repuesto_id: id, tipo: "sale", cantidad: 2, truck_id: ids.camion, obs: "salió para GTP 4325" });
    expect(r.status).toBe(201);
    const t = await lista();
    expect(t.repuestos.find((x) => x.id === id).existencia).toBe(3);
    expect(t.movimientos.find((m) => m.repuesto_id === id && m.cantidad === -2)).toMatchObject({ matricula: "GTP 4325", obs: "salió para GTP 4325", truck_id: ids.camion });
  });

  it("la matrícula y la observación de una salida son opcionales", async () => {
    const id = await idDe("Bomba de agua", "nueva");
    expect((await api("POST", "/taller/repuestos/movimiento", "mecanico", { repuesto_id: id, tipo: "sale", cantidad: 1 })).status).toBe(201);
  });

  it("una entrada suma", async () => {
    const id = await idDe("Bomba de agua", "nueva");
    expect((await api("POST", "/taller/repuestos/movimiento", "encargado", { repuesto_id: id, tipo: "entra", cantidad: 4 })).status).toBe(201);
    expect((await lista()).repuestos.find((r) => r.id === id).existencia).toBe(6);
  });

  it("no se puede sacar más de lo que hay (409) y la existencia no se mueve", async () => {
    const id = await idDe("Bomba de agua", "usada");
    const r = await api("POST", "/taller/repuestos/movimiento", "mecanico", { repuesto_id: id, tipo: "sale", cantidad: 2 });
    expect(r.status).toBe(409);
    expect((await lista()).repuestos.find((x) => x.id === id).existencia).toBe(1);
  });

  it("dos salidas a la vez de la última unidad: una entra y la otra recibe 409", async () => {
    const id = await idDe("Bomba de agua", "usada");
    const [a, b] = await Promise.all([
      api("POST", "/taller/repuestos/movimiento", "mecanico", { repuesto_id: id, tipo: "sale", cantidad: 1 }),
      api("POST", "/taller/repuestos/movimiento", "admin", { repuesto_id: id, tipo: "sale", cantidad: 1 }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect((await lista()).repuestos.find((r) => r.id === id).existencia).toBe(0);
  });

  it("repuesto o matrícula que no existen: 404 y 400", async () => {
    expect((await api("POST", "/taller/repuestos/movimiento", "mecanico", { repuesto_id: 99999, tipo: "entra", cantidad: 1 })).status).toBe(404);
    const id = await idDe("Bomba de agua", "nueva");
    expect((await api("POST", "/taller/repuestos/movimiento", "mecanico", { repuesto_id: id, tipo: "sale", cantidad: 1, truck_id: 99999 })).status).toBe(400);
  });
});

describe("editar", () => {
  it("corrige el nombre y la observación; chocar con otro de la misma condición da 409", async () => {
    const { repuestos } = await lista();
    const turbo = repuestos.find((r) => r.nombre.toLowerCase() === "turbo");
    expect((await api("POST", "/taller/repuestos/editar", "mecanico", { id: turbo.id, nombre: "Turbo Garrett", obs: "del 4325" })).status).toBe(200);
    expect((await lista()).repuestos.find((r) => r.id === turbo.id)).toMatchObject({ nombre: "Turbo Garrett", obs: "del 4325" });
    await alta("mecanico", { nombre: "Otro turbo", condicion: "reparada", cantidad: 1 });
    const choca = await api("POST", "/taller/repuestos/editar", "mecanico", { id: turbo.id, nombre: "otro  TURBO" });
    expect(choca.status).toBe(409);
    expect((await api("POST", "/taller/repuestos/editar", "mecanico", { id: 99999, nombre: "X" })).status).toBe(404);
  });
});

describe("quién puede qué", () => {
  it("el lector mira (200) pero no escribe (403); admin, encargado y mecánico escriben", async () => {
    expect((await api("GET", "/taller/repuestos", "lector")).status).toBe(200);
    for (const [url, b] of [
      ["/taller/repuestos", { nombre: "X", condicion: "nueva", cantidad: 1 }],
      ["/taller/repuestos/movimiento", { repuesto_id: 1, tipo: "entra", cantidad: 1 }],
      ["/taller/repuestos/editar", { id: 1, nombre: "X" }],
    ] as const) {
      expect((await api("POST", url, "lector", b)).status).toBe(403);
    }
    for (const rol of ["admin", "encargado", "mecanico"] as const) {
      expect((await alta(rol, { nombre: `Pieza ${rol}`, condicion: "nueva", cantidad: 1 })).status).toBe(201);
    }
  });

  it("lo que ve el encargado no trae precios (los repuestos no llevan)", async () => {
    expect((await api("GET", "/taller/repuestos", "encargado")).texto.toLowerCase()).not.toContain("precio");
  });
});
