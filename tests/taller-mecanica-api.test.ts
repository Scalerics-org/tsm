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

describe("repuestos que salen del stock en la MISMA reparación (atómico)", () => {
  const repuesto = async (nombre: string, entra: number) => {
    const id = (await base.db.prepare("INSERT INTO repuestos (nombre, nombre_clave, condicion) VALUES (?, ?, 'nueva')").bind(nombre, nombre.toLowerCase()).run()).meta.last_row_id as number;
    await base.db.prepare("INSERT INTO repuesto_movimientos (repuesto_id, fecha, cantidad) VALUES (?, '2026-12-01', ?)").bind(id, entra).run();
    return id;
  };
  const existencia = async (id: number) => (await base.db.prepare("SELECT COALESCE(SUM(cantidad), 0) AS n FROM repuesto_movimientos WHERE repuesto_id = ?").bind(id).first<{ n: number }>())!.n;
  const servicesDe = async (truck: number) => (await base.db.prepare("SELECT COUNT(*) AS n FROM taller_services WHERE truck_id = ?").bind(truck).first<{ n: number }>())!.n;
  const reparacion = (truck: number, fecha: string, repuesto_id: number, repuesto_cantidad?: number, extra: Record<string, unknown> = {}) => ({
    truck_id: truck,
    fecha,
    km: 95_000,
    tipos: [],
    items: [{ seccion: "Dirección", pieza: "Barras de dirección", accion: "nuevo", repuesto_id, ...(repuesto_cantidad == null ? {} : { repuesto_cantidad }) }],
    ...extra,
  });

  it("guarda la reparación y descuenta el repuesto en el mismo POST, ligado al service y al camión", async () => {
    const truck = await camion("GTP 5001");
    const rep = await repuesto("Barra de dirección izq", 3);
    const r = await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", rep, 2));
    expect(r.status).toBe(201);
    expect(await existencia(rep)).toBe(1);
    const mov = await base.db.prepare("SELECT cantidad, truck_id, service_id, obs FROM repuesto_movimientos WHERE repuesto_id = ? AND service_id IS NOT NULL").bind(rep).first<any>();
    expect(mov).toMatchObject({ cantidad: -2, truck_id: truck, service_id: r.body.data.id });
    expect(mov.obs).toContain("Barras de dirección");
  });

  it("si no alcanza el stock: 409 y la reparación NO se guarda (ni el service ni el movimiento)", async () => {
    const truck = await camion("GTP 5002");
    const rep = await repuesto("Terminal", 1);
    const r = await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", rep, 2));
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/No alcanza el stock/);
    expect(await servicesDe(truck)).toBe(0);
    expect(await existencia(rep)).toBe(1);
  });

  it("dos cargas a la vez por el último repuesto: una se guarda y la otra da 409, sin dejar stock negativo", async () => {
    const truck = await camion("GTP 5003");
    const rep = await repuesto("Amortiguador", 3);
    const [a, b] = await Promise.all([
      api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", rep, 2)),
      api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-11", rep, 2)),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await existencia(rep)).toBe(1);
    expect(await servicesDe(truck)).toBe(1);
  });

  it("el candado de la base frena aunque el servidor haya visto stock de sobra (se agota entre medio)", async () => {
    const truck = await camion("GTP 5004");
    const rep = await repuesto("Pulmón", 2);
    // Lo que vio el servidor al planear (2) ya no es cierto cuando escribe: simulamos sacando uno justo antes del batch.
    const { crearService } = await import("../api/repos/taller-services");
    const { planearService } = await import("../shared/taller/services-plan");
    const { contextoDeService } = await import("../api/repos/taller-services");
    const plan = planearService(reparacion(truck, "2026-12-10", rep, 2) as any, await contextoDeService(base.db, truck, null, "2026-12-11"));
    await base.db.prepare("INSERT INTO repuesto_movimientos (repuesto_id, fecha, cantidad) VALUES (?, '2026-12-10', -1)").bind(rep).run();
    await expect(crearService(base.db, plan, null)).rejects.toMatchObject({ estado: 409 });
    expect(await servicesDe(truck)).toBe(0);
    expect(await existencia(rep)).toBe(1);
  });

  it("un repuesto en una línea que no es «nuevo», o que no existe, se rechaza (400)", async () => {
    const truck = await camion("GTP 5005");
    const rep = await repuesto("Elástico", 5);
    const noNueva = reparacion(truck, "2026-12-10", rep, 1, { items: [{ seccion: "Suspensión", pieza: "Elásticos", accion: "reparado", repuesto_id: rep }] });
    expect((await api("POST", "/taller/services", "mecanico", noNueva)).status).toBe(400);
    expect((await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", 999_999, 1))).status).toBe(400);
    expect((await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", rep, 0))).status).toBe(400);
    expect(await servicesDe(truck)).toBe(0);
    expect(await existencia(rep)).toBe(5);
  });

  it("una carga inicial no gasta repuestos; borrar la reparación devuelve lo que sacó", async () => {
    const truck = await camion("GTP 5006");
    const rep = await repuesto("Campana", 4);
    const inicial = await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-01-10", rep, 2, { es_carga_inicial: true }));
    expect(inicial.status).toBe(201);
    expect(await existencia(rep)).toBe(4);
    const real = await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", rep, 3));
    expect(real.status).toBe(201);
    expect(await existencia(rep)).toBe(1);
    const borrar = await api("DELETE", `/taller/services/${real.body.data.id}?version=1`, "mecanico");
    expect(borrar.status).toBe(200);
    expect(await existencia(rep)).toBe(4);
  });

  it("editar un service no mueve el stock de repuestos, y no acepta repuestos", async () => {
    const truck = await camion("GTP 5007");
    const rep = await repuesto("Junta", 4);
    const r = await api("POST", "/taller/services", "mecanico", reparacion(truck, "2026-12-10", rep, 1));
    const editado = await api("PATCH", `/taller/services/${r.body.data.id}`, "mecanico", { ...reparacion(truck, "2026-12-10", rep, 1), version: 1 });
    expect(editado.status).toBe(400);
    expect(await existencia(rep)).toBe(3);
  });
});

describe("editar un service: sus salidas de repuestos siguen al service (SCAL-299)", () => {
  const repuestoConStock = async (nombre: string, entra: number) => {
    const id = (await base.db.prepare("INSERT INTO repuestos (nombre, nombre_clave, condicion) VALUES (?, ?, 'nueva')").bind(nombre, nombre.toLowerCase()).run()).meta.last_row_id as number;
    await base.db.prepare("INSERT INTO repuesto_movimientos (repuesto_id, fecha, cantidad, truck_id) VALUES (?, '2026-12-01', ?, NULL)").bind(id, entra).run();
    return id;
  };
  const movimientosDe = async (serviceId: number) =>
    (await base.db.prepare("SELECT truck_id, fecha, cantidad FROM repuesto_movimientos WHERE service_id = ?").bind(serviceId).all<any>()).results ?? [];

  it("cambiar el camión y la fecha del service cambia también los de su salida; el stock no se toca", async () => {
    const original = await camion("GTP 6001");
    const corregido = await camion("GTP 6002");
    const rep = await repuestoConStock("Rótula", 5);
    const creado = await api("POST", "/taller/services", "mecanico", {
      truck_id: original, fecha: "2026-12-10", km: 95_000, tipos: [],
      items: [{ seccion: "Dirección", pieza: "Rótula", accion: "nuevo", repuesto_id: rep, repuesto_cantidad: 2 }],
    });
    expect(creado.status).toBe(201);
    const serviceId = creado.body.data.id as number;
    expect(await movimientosDe(serviceId)).toEqual([{ truck_id: original, fecha: "2026-12-10", cantidad: -2 }]);

    const version = ((await api("GET", `/taller/services?truck_id=${original}`, "mecanico")).body.data as any[]).find((s) => s.id === serviceId).version;
    const editado = await api("PATCH", `/taller/services/${serviceId}`, "mecanico", {
      version, truck_id: corregido, fecha: "2026-12-12", km: 96_000, tipos: [],
      items: [{ seccion: "Dirección", pieza: "Rótula", accion: "reparado" }],
    });
    expect(editado.status).toBe(200);

    expect(await movimientosDe(serviceId)).toEqual([{ truck_id: corregido, fecha: "2026-12-12", cantidad: -2 }]);
    const existencia = (await base.db.prepare("SELECT COALESCE(SUM(cantidad), 0) AS n FROM repuesto_movimientos WHERE repuesto_id = ?").bind(rep).first<{ n: number }>())!.n;
    expect(existencia).toBe(3);
  });

  it("no toca los movimientos de repuestos que no son de ese service", async () => {
    const truck = await camion("GTP 6003");
    const rep = await repuestoConStock("Brazo", 4);
    const suelto = (await base.db.prepare("SELECT id FROM repuesto_movimientos WHERE repuesto_id = ?").bind(rep).first<{ id: number }>())!.id;
    const creado = await api("POST", "/taller/services", "mecanico", { truck_id: truck, fecha: "2026-12-10", km: 95_000, tipos: ["A"], items: [] });
    const version = ((await api("GET", `/taller/services?truck_id=${truck}`, "mecanico")).body.data as any[]).find((s) => s.id === creado.body.data.id).version;
    await api("PATCH", `/taller/services/${creado.body.data.id}`, "mecanico", { version, truck_id: truck, fecha: "2026-12-15", km: 95_500, tipos: ["A"], items: [] });
    const fila = await base.db.prepare("SELECT fecha, truck_id FROM repuesto_movimientos WHERE id = ?").bind(suelto).first<any>();
    expect(fila).toEqual({ fecha: "2026-12-01", truck_id: null });
  });
});