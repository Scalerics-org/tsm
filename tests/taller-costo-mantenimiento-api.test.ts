import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";
import { PIEZA } from "../shared/taller/tipos-de-service";

/**
 * GET /taller/costo-mantenimiento contra una D1 de verdad: el real (con el precio que quedó guardado en cada service) y el estimado
 * (con el último precio de hoy) de un camión tractor (service cada 25.000 km), el promedio de la flota, y quién lo puede pedir.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
type Rol = "mecanico" | "lector" | "encargado" | "admin";
const ids: Record<Rol, number> & { tractor: number; remolque: number; filtro: number; aceite: number } = { mecanico: 0, lector: 0, encargado: 0, admin: 0, tractor: 0, remolque: 0, filtro: 0, aceite: 0 };

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
const usuario = async (email: string, role: string) => (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;
const camion = async (patente: string, tipo: string, clase: string) =>
  (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, ?, 0, 200000, 0, 'disponible', ?)").bind(patente, tipo, clase).run()).meta.last_row_id as number;

const serviceA = (fecha: string, km: number) => ({
  truck_id: ids.tractor,
  fecha,
  km,
  tipos: ["A"],
  items: [
    { seccion: "Motor", pieza: PIEZA.filtroAceite, accion: "nuevo", insumo_id: ids.filtro, cantidad: 1 },
    { seccion: "Motor", pieza: PIEZA.aceiteMotor, accion: "nuevo", insumo_id: ids.aceite, cantidad: 40 },
  ],
});
const precios = (filtro: number, aceite: number) =>
  Promise.all([api("PATCH", `/taller/insumos/${ids.filtro}`, "mecanico", { precio_usd: filtro }), api("PATCH", `/taller/insumos/${ids.aceite}`, "mecanico", { precio_usd: aceite })]);
const costo = async (rol: Rol = "mecanico") => api("GET", "/taller/costo-mantenimiento", rol);
const delTractor = async (rol: Rol = "mecanico") => (await costo(rol)).body.data.camiones.find((f: any) => f.truck_id === ids.tractor);

beforeAll(async () => {
  base = await baseReal();
  for (const rol of ["mecanico", "lector", "encargado", "admin"] as Rol[]) ids[rol] = await usuario(`${rol}@costo.test`, rol);
  ids.tractor = await camion("GTP 8000", "CAMION TRACTOR", "camion");
  ids.remolque = await camion("RMQ 0001", "SEMIRREMOLQUE 3 EJES", "remolque");
  ids.filtro = (await api("POST", "/taller/insumos", "mecanico", { tipo: "aceite_motor", modelo: "F1", precio_usd: 10 })).body.data.id;
  ids.aceite = (await api("POST", "/taller/insumos", "mecanico", { tipo: "motor", modelo: "A1", precio_usd: 4 })).body.data.id;
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("GET /taller/costo-mantenimiento", () => {
  it("sin services con precio: el real dice que no hay datos suficientes y el estimado que todavía no hay service", async () => {
    const f = await delTractor();
    expect(f.real).toMatchObject({ usd_por_km: null, motivo: "todavía no hay datos suficientes" });
    expect(f.estimado).toMatchObject({ usd_por_km: null, intervalo_km: 25_000 });
    expect(f.estimado.motivo).toMatch(/ningún service/);
  });

  it("el real usa el precio guardado en cada service (sin el último); el estimado el de hoy, y cada uno se mueve por lo suyo", async () => {
    // Service 1 a 10 + 40 L × 4 = 170; el precio sube; services 2 y 3 a 12 + 40 × 5 = 212.
    expect((await api("POST", "/taller/services", "mecanico", serviceA("2026-01-10", 100_000))).status).toBe(201);
    await precios(12, 5);
    expect((await api("POST", "/taller/services", "mecanico", serviceA("2026-04-10", 130_000))).status).toBe(201);
    expect((await api("POST", "/taller/services", "mecanico", serviceA("2026-07-10", 160_000))).status).toBe(201);

    const f = await delTractor();
    // Real: (170 + 212) ÷ (160.000 − 100.000) = 382 / 60.000.
    expect(f.real).toMatchObject({ usd: 382, km: 60_000, services: 2, desde: "2026-01-10", hasta: "2026-07-10", sin_precio: 0, motivo: null });
    expect(f.real.usd_por_km).toBeCloseTo(382 / 60_000, 8);
    // Estimado: 12 + 40 × 5 = 212 ÷ 25.000 km (el último service, a precios de hoy).
    expect(f.estimado).toMatchObject({ usd: 212, intervalo_km: 25_000, service_fecha: "2026-07-10", faltan: [], motivo: null });
    expect(f.estimado.usd_por_km).toBeCloseTo(212 / 25_000, 8);

    // Si el precio sube de nuevo, el estimado se mueve y el real no.
    await precios(20, 5);
    const g = await delTractor();
    expect(g.estimado.usd).toBe(220);
    expect(g.real.usd_por_km).toBeCloseTo(382 / 60_000, 8);
  });

  it("si a un insumo del último service le falta el precio hoy, el estimado no se muestra y dice cuál falta", async () => {
    await api("PATCH", `/taller/insumos/${ids.filtro}`, "mecanico", { precio_usd: null });
    const f = await delTractor();
    expect(f.estimado).toMatchObject({ usd: null, usd_por_km: null, faltan: [PIEZA.filtroAceite] });
    expect(f.estimado.motivo).toMatch(/^faltan precios de: /);
    await precios(12, 5);
  });

  it("un remolque no tiene intervalo por km: sin estimado; y el promedio de la flota sólo cuenta a los que tienen número", async () => {
    const data = (await costo()).body.data;
    const r = data.camiones.find((x: any) => x.truck_id === ids.remolque);
    expect(r.estimado.usd_por_km).toBeNull();
    expect(r.estimado.motivo).toMatch(/intervalo/);
    const tractor = data.camiones.find((x: any) => x.truck_id === ids.tractor);
    expect(data.promedio_real).toBeCloseTo(tractor.real.usd_por_km, 10);
    expect(data.promedio_estimado).toBeCloseTo(tractor.estimado.usd_por_km, 10);
  });

  it("el administrador, el mecánico y el lector lo ven; al encargado, 403 sin datos", async () => {
    for (const rol of ["admin", "mecanico", "lector"] as Rol[]) {
      const r = await costo(rol);
      expect(r.status).toBe(200);
      expect(r.body.data.camiones.length).toBeGreaterThan(0);
    }
    const e = await costo("encargado");
    expect(e.status).toBe(403);
    expect(e.body.data).toBeUndefined();
    expect(JSON.stringify(e.body)).not.toMatch(/usd/);
  });

  it("es sólo de lectura: no hay forma de escribir en esa ruta", async () => {
    expect((await api("POST", "/taller/costo-mantenimiento", "mecanico", {})).status).toBeGreaterThanOrEqual(400);
    expect((await api("POST", "/taller/costo-mantenimiento", "lector", {})).status).toBe(403);
  });
});
