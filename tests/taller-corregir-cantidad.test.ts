import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Corregir una cantidad de stock (SCAL-313): restar con un ajuste (hasta 0 y por debajo de 0, como siempre) y «pasar a otro modelo»
 * (`POST /taller/insumos/:id/pasar`): dos ajustes en un solo batch. Contra una D1 de verdad con todas las migraciones.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";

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
const usuario = async (email: string, role: string) => (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;
const crear = async (b: object) => (await api("POST", "/taller/insumos", "mecanico", b)).body.data;
const existencia = async (id: number) => ((await api("GET", "/taller/insumos", "mecanico")).body.data as any[]).find((i) => i.id === id).existencia as number;
const movimientos = async (id: number) => (await api("GET", `/taller/insumos/${id}/movimientos`, "admin")).body.data as any[];
const cargar = (id: number, cantidad: number) => api("POST", `/taller/insumos/${id}/movimientos`, "mecanico", { tipo: "compra", cantidad, fecha: "2026-12-01" });

beforeAll(async () => {
  base = await baseReal();
  ids.camion = (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('COR 0001', '', '', 0, 'CAMION CHICO', 0, 10000, 0, 'disponible', 'camion')").run()).meta.last_row_id as number;
  ids.admin = await usuario("a@cor.test", "admin");
  ids.encargado = await usuario("e@cor.test", "encargado");
  ids.mecanico = await usuario("m@cor.test", "mecanico");
  ids.lector = await usuario("l@cor.test", "lector");
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("restar con un ajuste (lo que hace el botón Restar)", () => {
  it("restar dejando el stock en cero y por debajo de cero se permite, como siempre", async () => {
    const f = await crear({ tipo: "aceite_motor", marca: "Mann", modelo: "R-1" });
    await cargar(f.id, 5);
    expect((await api("POST", `/taller/insumos/${f.id}/movimientos`, "mecanico", { tipo: "ajuste", cantidad: -5, obs: "Cargué en el modelo equivocado" })).status).toBe(201);
    expect(await existencia(f.id)).toBe(0);
    expect((await api("POST", `/taller/insumos/${f.id}/movimientos`, "mecanico", { tipo: "ajuste", cantidad: -2, obs: "Conteo" })).status).toBe(201);
    expect(await existencia(f.id)).toBe(-2);
  });
});

describe("pasar a otro modelo", () => {
  it("deja los dos movimientos (resta y suma) con su motivo, sin precio y sin service", async () => {
    const mal = await crear({ tipo: "aire_exterior", marca: "Mann", modelo: "P-MAL" });
    const bien = await crear({ tipo: "aire_exterior", marca: "Mann", modelo: "P-BIEN" });
    await cargar(mal.id, 5);
    const r = await api("POST", `/taller/insumos/${mal.id}/pasar`, "mecanico", { hacia: bien.id, cantidad: 1, obs: "Cargué en el modelo equivocado" });
    expect(r.status).toBe(201);
    expect(r.body.data.desde.existencia).toBe(4);
    expect(r.body.data.hacia.existencia).toBe(1);
    expect(await existencia(mal.id)).toBe(4);
    expect(await existencia(bien.id)).toBe(1);
    const sale = (await movimientos(mal.id)).find((m) => m.cantidad === -1);
    const entra = (await movimientos(bien.id)).find((m) => m.cantidad === 1);
    expect(sale).toMatchObject({ service_id: null, precio_usd: null });
    expect(sale.obs).toContain("Cargué en el modelo equivocado");
    expect(sale.obs).toContain("P-BIEN");
    expect(entra).toMatchObject({ service_id: null, precio_usd: null });
    expect(entra.obs).toContain("Cargué en el modelo equivocado");
    expect(entra.obs).toContain("P-MAL");
    const filas = await base.db.prepare("SELECT created_by FROM insumo_movimientos WHERE insumo_id IN (?, ?) AND cantidad IN (-1, 1)").bind(mal.id, bien.id).all<{ created_by: number }>();
    expect(filas.results.every((f) => f.created_by === ids.mecanico)).toBe(true);
  });

  it("acepta decimales (litros) y deja el stock del origen en negativo si hace falta", async () => {
    const a = await crear({ tipo: "motor", marca: "Shell", modelo: "P-ACEITE-A" });
    const b = await crear({ tipo: "motor", marca: "Shell", modelo: "P-ACEITE-B" });
    const r = await api("POST", `/taller/insumos/${a.id}/pasar`, "mecanico", { hacia: b.id, cantidad: "2,5", obs: "Error de carga" });
    expect(r.status).toBe(201);
    expect(await existencia(a.id)).toBe(-2.5);
    expect(await existencia(b.id)).toBe(2.5);
  });

  it("el encargado también puede, y no ve ningún precio en lo que contesta", async () => {
    const a = await crear({ tipo: "cabina", marca: "", modelo: "P-ENC-A", precio_usd: 33.5 });
    const b = await crear({ tipo: "cabina", marca: "", modelo: "P-ENC-B" });
    await api("PATCH", `/taller/insumos/${a.id}`, "admin", { precio_usd: 33.5 });
    const r = await api("POST", `/taller/insumos/${a.id}/pasar`, "encargado", { hacia: b.id, cantidad: 1, obs: "Error" });
    expect(r.status).toBe(201);
    expect(r.texto).not.toMatch(/precio_usd|33/);
  });

  it("el lector no puede", async () => {
    const a = await crear({ tipo: "caja", marca: "", modelo: "P-LEC-A" });
    const b = await crear({ tipo: "caja", marca: "", modelo: "P-LEC-B" });
    const r = await api("POST", `/taller/insumos/${a.id}/pasar`, "lector", { hacia: b.id, cantidad: 1, obs: "x" });
    expect(r.status).toBe(403);
    expect(await existencia(b.id)).toBe(0);
  });

  it("entradas malas: 400/404 y no se mueve nada", async () => {
    const a = await crear({ tipo: "diferencial", marca: "", modelo: "P-MAL-A" });
    const b = await crear({ tipo: "diferencial", marca: "", modelo: "P-MAL-B" });
    const otroTipo = await crear({ tipo: "hidraulico", marca: "", modelo: "P-MAL-C" });
    const aceite = await crear({ tipo: "motor", marca: "", modelo: "P-MAL-D" });
    const deBaja = await crear({ tipo: "diferencial", marca: "", modelo: "P-MAL-E" });
    await api("PATCH", `/taller/insumos/${deBaja.id}`, "mecanico", { activo: false });
    const buenas = { hacia: b.id, cantidad: 1, obs: "Error" };
    const casos: [string, number, number, object][] = [
      ["el mismo modelo", a.id, 400, { ...buenas, hacia: a.id }],
      ["de otro tipo", a.id, 400, { ...buenas, hacia: otroTipo.id }],
      ["de otra clase (aceite)", a.id, 400, { ...buenas, hacia: aceite.id }],
      ["a un modelo de baja", a.id, 400, { ...buenas, hacia: deBaja.id }],
      ["sin destino", a.id, 400, { cantidad: 1, obs: "Error" }],
      ["destino que no es número", a.id, 400, { ...buenas, hacia: "7" }],
      ["destino inexistente", a.id, 404, { ...buenas, hacia: 999_999 }],
      ["cantidad cero", a.id, 400, { ...buenas, cantidad: 0 }],
      ["cantidad negativa", a.id, 400, { ...buenas, cantidad: -1 }],
      ["cantidad en texto", a.id, 400, { ...buenas, cantidad: "mucho" }],
      ["sin motivo", a.id, 400, { hacia: b.id, cantidad: 1 }],
      ["motivo en blanco", a.id, 400, { ...buenas, obs: "   " }],
      ["fecha que no es un día", a.id, 400, { ...buenas, fecha: "ayer" }],
      ["origen inexistente", 999_999, 404, buenas],
    ];
    for (const [que, origen, estado, cuerpo] of casos) {
      const r = await api("POST", `/taller/insumos/${origen}/pasar`, "mecanico", cuerpo);
      expect({ que, estado: r.status }).toEqual({ que, estado });
    }
    const cuenta = await base.db.prepare("SELECT COUNT(*) AS n FROM insumo_movimientos WHERE insumo_id IN (?, ?, ?, ?, ?)").bind(a.id, b.id, otroTipo.id, aceite.id, deBaja.id).first<{ n: number }>();
    expect(cuenta?.n).toBe(0);
  });

  it("no cambia el costo de un service: los ajustes no llevan precio ni son salidas de un service", async () => {
    const a = await crear({ tipo: "centrifugo", marca: "", modelo: "P-COSTO-A" });
    const b = await crear({ tipo: "centrifugo", marca: "", modelo: "P-COSTO-B" });
    await api("PATCH", `/taller/insumos/${a.id}`, "admin", { precio_usd: 20 });
    await cargar(a.id, 3);
    const s = await api("POST", "/taller/services", "mecanico", {
      truck_id: ids.camion,
      fecha: "2026-12-04",
      km: 10000,
      tipos: ["A"],
      items: [{ seccion: "Filtros", pieza: "Centrífugo", accion: "nuevo", insumo_id: a.id }],
    });
    expect(s.status).toBe(201);
    const costoAntes = ((await api("GET", "/taller/services", "admin")).body.data as any[]).find((x) => x.id === s.body.data.id).costo;
    expect(costoAntes.usd).toBe(20);
    expect((await api("POST", `/taller/insumos/${a.id}/pasar`, "mecanico", { hacia: b.id, cantidad: 1, obs: "Error" })).status).toBe(201);
    expect((await api("POST", `/taller/insumos/${b.id}/pasar`, "mecanico", { hacia: a.id, cantidad: 1, obs: "Error" })).status).toBe(201);
    const costoDespues = ((await api("GET", "/taller/services", "admin")).body.data as any[]).find((x) => x.id === s.body.data.id).costo;
    expect(costoDespues).toEqual(costoAntes);
  });
});
