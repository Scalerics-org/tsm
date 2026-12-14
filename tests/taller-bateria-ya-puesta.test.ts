import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { garantiaDeLaBateria, sumarMeses } from "../shared/taller/baterias";
import { baseReal } from "./helpers/d1-real";

/**
 * Cargar una batería que YA ESTÁ puesta (sin pasar por Stock), por la API contra una D1 de verdad: todo en un solo guardado,
 * sin rastro si algo falla, con fechas viejas y el aviso verde / ámbar / rojo bien calculado.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, camion2: 0, mecanico: 0, encargado: 0, lector: 0, admin: 0, miguel: 0, chofer: 0 };
type Rol = "mecanico" | "encargado" | "lector" | "admin";
const hoy = new Date().toISOString().slice(0, 10);

async function camion(plate: string) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, 1000, 0, 'disponible', 'camion')")
    .bind(plate)
    .run();
  return r.meta.last_row_id as number;
}
async function usuario(email: string, role: string) {
  return (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.camion = await camion("YP 0001");
  ids.camion2 = await camion("YP 0002");
  ids.mecanico = await usuario("m@yp.test", "mecanico");
  ids.encargado = await usuario("e@yp.test", "encargado");
  ids.lector = await usuario("l@yp.test", "lector");
  ids.admin = await usuario("a@yp.test", "admin");
  ids.miguel = (await base.db.prepare("INSERT INTO mecanicos (nombre) VALUES ('Miguel')").run()).meta.last_row_id as number;
  ids.chofer = (await base.db.prepare("INSERT INTO drivers (name, document) VALUES ('Carlos', 'YP-CI-1')").run()).meta.last_row_id as number;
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
  return { status: res.status, texto, body: (() => { try { return JSON.parse(texto); } catch { return null; } })() as any };
}

const conteos = async () => {
  const f = async (t: string) => (await base.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())!.n;
  return { modelos: await f("bateria_modelos"), baterias: await f("baterias"), puestas: await f("bateria_puestas") };
};
const NUEVO = { marca: "Moura", modelo: "M180", amperes: 180 };

describe("cargar una batería que ya está puesta", () => {
  it("con modelo nuevo: crea el modelo (garantía 18 por defecto), la batería «puesta» y la puesta abierta, todo junto", async () => {
    const antes = await conteos();
    const r = await api("POST", "/taller/baterias/ya-puesta", "mecanico", {
      modelo_nuevo: NUEVO, truck_id: ids.camion, posicion: 1, fecha: "2025-03-10", donde: "Vendedor Montevideo", mecanico_id: ids.miguel, driver_id: ids.chofer, codigo: "YP-1",
    });
    expect(r.status).toBe(201);
    expect(await conteos()).toEqual({ modelos: antes.modelos + 1, baterias: antes.baterias + 1, puestas: antes.puestas + 1 });
    const d = (await api("GET", "/taller/baterias", "mecanico")).body.data;
    const m = d.modelos.find((x: any) => x.marca === "Moura");
    expect(m).toMatchObject({ amperes: 180, garantia_meses: 18, activo: 1 });
    const b = d.baterias.find((x: any) => x.codigo === "YP-1");
    expect(b).toMatchObject({ estado: "puesta", modelo_id: m.id, fecha_compra: null });
    const p = d.puestas.find((x: any) => x.bateria_id === b.id);
    expect(p).toMatchObject({ truck_id: ids.camion, posicion: 1, desde: "2025-03-10", hasta: null, donde: "Vendedor Montevideo", mecanico_nombre: "Miguel", chofer_nombre: "Carlos" });
  });

  it("con un modelo que ya existe y la fecha de compra: la garantía corre desde la compra", async () => {
    const modelo = (await api("GET", "/taller/baterias", "mecanico")).body.data.modelos[0].id;
    const r = await api("POST", "/taller/baterias/ya-puesta", "mecanico", { modelo_id: modelo, truck_id: ids.camion, posicion: 2, fecha: "2025-04-01", fecha_compra: "2025-02-01", mecanico_texto: "El del barrio" });
    expect(r.status).toBe(201);
    const b = (await api("GET", "/taller/baterias", "mecanico")).body.data.baterias.find((x: any) => x.estado === "puesta" && x.fecha_compra === "2025-02-01");
    expect(b).toBeTruthy();
    const p = (await base.db.prepare("SELECT mecanico_texto AS t FROM bateria_puestas WHERE bateria_id = ?").bind(b.id).first<{ t: string }>())!;
    expect(p.t).toBe("El del barrio");
  });

  it("el aviso sale bien con fechas viejas: vencida = rojo, a punto de vencer = ámbar, reciente = verde (18 meses)", () => {
    const g = (desde: string) => garantiaDeLaBateria({ fecha_compra: null, garantia_meses: 18 }, desde, hoy)!;
    expect(g(sumarMeses(hoy, -19)).estado).toBe("rojo");
    expect(g(sumarMeses(hoy, -17)).estado).toBe("ambar");
    expect(g(sumarMeses(hoy, -3)).estado).toBe("verde");
    // Con compra anterior a la colocación manda la compra: puesta hace 3 meses pero comprada hace 19 → vencida.
    expect(garantiaDeLaBateria({ fecha_compra: sumarMeses(hoy, -19), garantia_meses: 18 }, sumarMeses(hoy, -3), hoy)!.estado).toBe("rojo");
  });

  it("posición ocupada: 409 y no queda NADA (ni el modelo nuevo)", async () => {
    const antes = await conteos();
    const r = await api("POST", "/taller/baterias/ya-puesta", "mecanico", { modelo_nuevo: { marca: "Bosch", modelo: "S5", amperes: 100 }, truck_id: ids.camion, posicion: 1, fecha: "2025-03-10" });
    expect(r.status).toBe(409);
    expect(await conteos()).toEqual(antes);
  });

  it("un código repetido falla a mitad del guardado y deshace todo: tampoco queda el modelo nuevo", async () => {
    const antes = await conteos();
    const r = await api("POST", "/taller/baterias/ya-puesta", "mecanico", { modelo_nuevo: { marca: "Bosch", modelo: "S5", amperes: 100 }, truck_id: ids.camion2, posicion: 1, fecha: "2025-03-10", codigo: "yp 1" });
    expect(r.status).toBe(409);
    expect(await conteos()).toEqual(antes);
    expect(await base.db.prepare("SELECT 1 AS x FROM bateria_modelos WHERE marca = 'Bosch'").first()).toBeNull();
  });

  it("rechazos: sin modelo, modelo y modelo nuevo a la vez, fecha futura, compra posterior a la colocación, posición fuera de rango, mecánico inexistente", async () => {
    const antes = await conteos();
    const base_ = { truck_id: ids.camion2, posicion: 1, fecha: "2025-03-10" };
    const modelo = (await api("GET", "/taller/baterias", "mecanico")).body.data.modelos[0].id;
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", base_)).status).toBe(400);
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { ...base_, modelo_id: modelo, modelo_nuevo: NUEVO })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { ...base_, modelo_id: modelo, fecha: "2999-01-01" })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { ...base_, modelo_id: modelo, fecha_compra: "2025-05-01" })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { ...base_, modelo_id: modelo, posicion: 3 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { ...base_, modelo_id: modelo, mecanico_id: 99999 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { ...base_, modelo_id: 99999 })).status).toBe(404);
    expect(await conteos()).toEqual(antes);
  });

  it("el encargado carga, pero su precio se ignora y no recibe ninguno; admin y mecánico sí lo guardan", async () => {
    const modelo = (await api("GET", "/taller/baterias", "mecanico")).body.data.modelos[0].id;
    expect((await api("POST", "/taller/baterias/ya-puesta", "encargado", { modelo_id: modelo, truck_id: ids.camion2, posicion: 1, fecha: "2025-03-10", codigo: "ENC-YP", precio_usd: 999 })).status).toBe(201);
    expect((await base.db.prepare("SELECT precio_usd AS p FROM baterias WHERE codigo = 'ENC-YP'").first<{ p: number | null }>())!.p).toBeNull();
    expect((await api("GET", "/taller/baterias", "encargado")).texto).not.toContain("precio");
    expect((await api("POST", "/taller/baterias/ya-puesta", "mecanico", { modelo_id: modelo, truck_id: ids.camion2, posicion: 2, fecha: "2025-03-10", codigo: "MEC-YP", precio_usd: 210 })).status).toBe(201);
    expect((await base.db.prepare("SELECT precio_usd AS p FROM baterias WHERE codigo = 'MEC-YP'").first<{ p: number }>())!.p).toBe(210);
  });

  it("el lector no puede cargar (403) y no queda nada", async () => {
    const antes = await conteos();
    expect((await api("POST", "/taller/baterias/ya-puesta", "lector", { modelo_nuevo: NUEVO, truck_id: ids.camion, posicion: 3, fecha: "2025-03-10" })).status).toBe(403);
    expect(await conteos()).toEqual(antes);
  });
});