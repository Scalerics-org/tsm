import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Mecánica contra una D1 de verdad: una reparación suelta (service sin tipo) no cuenta como «último service» (ni para el aviso de km
 * del servidor), el lector mira y no escribe, y el script de solo lectura detecta qué camiones cambian de próximo service.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, otro: 0, mecanico: 0, lector: 0 };
type Rol = "mecanico" | "lector";

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
const camion = async (patente: string) =>
  (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, 200000, 0, 'disponible', 'camion')").bind(patente).run()).meta.last_row_id as number;
const usuario = async (email: string, role: string) => (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;

const REPARACION = (truck_id: number, fecha: string, km: number) => ({
  truck_id,
  fecha,
  km,
  tipos: [],
  obs: "Barra de dirección: una reparada y la otra nueva.",
  items: [
    { seccion: "Dirección", pieza: "Barras de dirección", accion: "reparado", obs: "La del lado izquierdo" },
    { seccion: "Dirección", pieza: "Barras de dirección", accion: "nuevo", obs: "La del lado derecho" },
  ],
});

beforeAll(async () => {
  base = await baseReal();
  ids.camion = await camion("GTP 4238");
  ids.otro = await camion("GTP 0001");
  ids.mecanico = await usuario("m@mec.test", "mecanico");
  ids.lector = await usuario("l@mec.test", "lector");
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("una reparación con dos renglones (el caso de Raúl: GTP 4238, barra de dirección)", () => {
  it("se guarda sin tipo, con sus dos renglones, y vuelve en el listado del camión", async () => {
    const r = await api("POST", "/taller/services", "mecanico", REPARACION(ids.camion, "2026-12-09", 150_000));
    expect(r.status).toBe(201);
    const s = ((await api("GET", `/taller/services?truck_id=${ids.camion}`, "mecanico")).body.data as any[])[0];
    expect(s.tipos).toBe("");
    expect(s.items.map((i: any) => [i.seccion, i.pieza, i.accion])).toEqual([
      ["Dirección", "Barras de dirección", "reparado"],
      ["Dirección", "Barras de dirección", "nuevo"],
    ]);
  });

  it("el lector mira (200) y no escribe (403)", async () => {
    expect((await api("GET", `/taller/services?truck_id=${ids.camion}`, "lector")).status).toBe(200);
    expect((await api("POST", "/taller/services", "lector", REPARACION(ids.camion, "2026-12-09", 150_000))).status).toBe(403);
  });
});

describe("un trabajo sin pieza junto a un renglón con pieza", () => {
  it("se guarda: «General» sin componente más una pieza reparada, sin tipo y sin avisos", async () => {
    const camionNuevo = await camion("GTP 7777");
    const r = await api("POST", "/taller/services", "mecanico", {
      truck_id: camionNuevo,
      fecha: "2026-12-10",
      km: 90_000,
      tipos: [],
      items: [
        { seccion: "General", sujeto: "Trabajo", pieza: "Soldadura de soporte de tanque", accion: "hecho", obs: "" },
        { seccion: "Dirección", sujeto: "", pieza: "Terminales", accion: "reparado", obs: "" },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.avisos).toEqual([]);
    const s = ((await api("GET", `/taller/services?truck_id=${camionNuevo}`, "mecanico")).body.data as any[])[0];
    expect(s.tipos).toBe("");
    expect(s.items.map((i: any) => [i.seccion, i.sujeto, i.pieza, i.accion])).toEqual([
      ["General", "Trabajo", "Soldadura de soporte de tanque", "hecho"],
      ["Dirección", "", "Terminales", "reparado"],
    ]);
  });
});
describe("la reparación no es el «último service»", () => {
  it("un service común con menos km que la reparación NO avisa de km menor (la reparación no cuenta)", async () => {
    const antes = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-06-01", km: 100_000, tipos: ["A"] });
    expect(antes.status).toBe(201);
    const despues = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-10", km: 120_000, tipos: ["B"] });
    expect(despues.status).toBe(201);
    // Contra el service A (100.000) no hay nada que avisar; contra la reparación (150.000) habría avisado.
    expect(despues.body.data.avisos).toEqual([]);
  });

  it("un service común con menos km que OTRO service común sí avisa (el aviso sigue funcionando)", async () => {
    const r = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-11", km: 110_000, tipos: ["B"] });
    expect(r.status).toBe(201);
    expect(r.body.data.avisos.join(" ")).toContain("menor que el del último service");
  });
});

describe("el script de lectura: qué camiones cambian de próximo service", () => {
  const sql = () => readFileSync("scripts/mecanica-reparaciones-que-contaban.sql", "utf8");

  it("lista el camión cuyo último service era una reparación, con el km de antes y el de ahora", async () => {
    // Un camión nuevo: service A (100.000) y después una reparación más nueva (150.000) → antes contaba la reparación.
    await api("POST", "/taller/services", "mecanico", { truck_id: ids.otro, fecha: "2026-05-01", km: 100_000, tipos: ["A"] });
    await api("POST", "/taller/services", "mecanico", REPARACION(ids.otro, "2026-11-01", 150_000));
    const { results } = await base.db.prepare(sql()).all<any>();
    const fila = results.find((r) => r.plate === "GTP 0001");
    expect(fila).toMatchObject({ antes_km: 150_000, ahora_km: 100_000, cambia_el_proximo_en_km: -50_000 });
  });

  it("no lista a un camión cuyo último service ya era de mantenimiento", async () => {
    const { results } = await base.db.prepare(sql()).all<any>();
    expect(results.map((r) => r.plate)).not.toContain("GTP 4238");
  });
});
