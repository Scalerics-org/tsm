import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * SCAL-236 contra una D1 de verdad (todas las migraciones): una reparación suelta ES un service, así que se prueba que se guarde
 * con sus ítems y su líquido (descuenta stock), que un control («todo bien») no cambie nada, que un service tenga varios mecánicos
 * y que lo cargado con un solo mecánico siga igual.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, admin: 0, mecanico: 0, lector: 0, miguel: 0, liquido: 0 };
type Rol = "admin" | "mecanico" | "lector";

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

async function usuario(email: string, role: string) {
  return (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;
}

const existencia = async () => ((await api("GET", "/taller/insumos", "mecanico")).body.data as any[]).find((i) => i.id === ids.liquido).existencia as number;
const delCamion = async () => (await api("GET", `/taller/services?truck_id=${ids.camion}`, "mecanico")).body.data as any[];
const filasDeMecanicos = async (serviceId: number) =>
  (await base.db.prepare("SELECT COUNT(*) AS n FROM taller_service_mecanicos WHERE service_id = ?").bind(serviceId).first<{ n: number }>())!.n;

const REPARACION_DE_CAJA = (extra: object = {}) => ({
  truck_id: 0,
  fecha: "2026-12-04",
  km: 182_400,
  tipos: [],
  obs: "Se desarmó la caja y se rearmó con líquido nuevo.",
  items: [
    { seccion: "Caja de cambios", pieza: "Prensa y disco", accion: "reparado", obs: "Desarmada y rearmada" },
    { seccion: "Líquidos", pieza: "Líquido de caja y diferencial", accion: "nuevo", insumo_id: 0, cantidad: 12 },
  ],
  ...extra,
});

beforeAll(async () => {
  base = await baseReal();
  ids.camion = (
    await base.db
      .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('CMP 0001', '', '', 0, 'TRACTOR DOBLE EJE', 0, 200000, 0, 'disponible', 'camion')")
      .run()
  ).meta.last_row_id as number;
  ids.admin = await usuario("a@cmp.test", "admin");
  ids.mecanico = await usuario("m@cmp.test", "mecanico");
  ids.lector = await usuario("l@cmp.test", "lector");
  ids.miguel = (await api("POST", "/taller/mecanicos", "mecanico", { nombre: "Miguel" })).body.data.id;
  ids.liquido = (await api("POST", "/taller/insumos", "mecanico", { tipo: "caja_diferencial", marca: "Shell", modelo: "Spirax" })).body.data.id;
  await api("POST", `/taller/insumos/${ids.liquido}/movimientos`, "mecanico", { tipo: "compra", cantidad: 20, fecha: "2026-12-01" });
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("una reparación suelta de la caja", () => {
  it("se guarda como un service «otro» con sus ítems y descuenta el líquido del stock", async () => {
    const r = await api("POST", "/taller/services", "mecanico", REPARACION_DE_CAJA({ truck_id: ids.camion, items: REPARACION_DE_CAJA().items.map((i) => ("insumo_id" in i ? { ...i, insumo_id: ids.liquido } : i)) }));
    expect(r.status).toBe(201);
    expect(await existencia()).toBe(8);
    const s = (await delCamion())[0];
    expect(s.tipos).toBe("");
    expect(s.items.map((i: any) => [i.seccion, i.pieza, i.accion])).toEqual([
      ["Caja de cambios", "Prensa y disco", "reparado"],
      ["Líquidos", "Líquido de caja y diferencial", "nuevo"],
    ]);
  });
});

describe("el control: revisado, todo bien", () => {
  it("se guarda sin ítems y sin observación (no obliga a escribir) y no toca el stock", async () => {
    const r = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 183_000, tipos: ["CT"] });
    expect(r.status).toBe(201);
    expect(await existencia()).toBe(8);
    const s = (await delCamion()).find((x) => x.tipos === "CT")!;
    expect(s).toMatchObject({ obs: "", items: [] });
  });

  it("con componentes revisados y observación los guarda como «revisado»", async () => {
    const r = await api("POST", "/taller/services", "admin", {
      truck_id: ids.camion,
      fecha: "2026-12-06",
      km: 183_100,
      tipos: ["CT"],
      obs: "Todo bien, sin pérdidas.",
      items: [{ seccion: "Diferencial", pieza: "Todo el componente", accion: "revisado" }],
    });
    expect(r.status).toBe(201);
    const s = (await delCamion()).find((x) => x.fecha === "2026-12-06")!;
    expect(s.obs).toBe("Todo bien, sin pérdidas.");
    expect(s.items).toHaveLength(1);
  });

  it("un control con cambios, con insumos o mezclado con otro tipo se rechaza (400)", async () => {
    const cambio = { truck_id: ids.camion, fecha: "2026-12-06", km: 183_100, tipos: ["CT"], items: [{ seccion: "Motor", pieza: "Alternador", accion: "reparado" }] };
    expect((await api("POST", "/taller/services", "mecanico", cambio)).status).toBe(400);
    const insumo = { ...cambio, items: [{ seccion: "Líquidos", pieza: "Líquido de caja y diferencial", accion: "revisado", insumo_id: ids.liquido, cantidad: 1 }] };
    expect((await api("POST", "/taller/services", "mecanico", insumo)).status).toBe(400);
    expect((await api("POST", "/taller/services", "mecanico", { ...cambio, tipos: ["A", "CT"], items: [] })).status).toBe(400);
    expect(await existencia()).toBe(8);
  });

  it("su km no dispara el aviso de «km menor que el último service»: sólo cuentan los services de trabajo", async () => {
    // El control de más arriba tiene 183.100 km; un service de trabajo anterior a ese km no debe compararse con él.
    const r = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-07", km: 183_000, tipos: ["D"], items: [] });
    expect(r.status).toBe(201);
    expect(r.body.data.avisos).toEqual([]);
  });
});

describe("varios mecánicos por service", () => {
  it("se guardan en orden (de la lista y escritos a mano) y se leen como «Miguel y Chelo»", async () => {
    const r = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-08", km: 184_000, tipos: ["D"], mecanicos: [{ id: ids.miguel }, { texto: "Chelo" }] });
    expect(r.status).toBe(201);
    const s = (await delCamion()).find((x) => x.id === r.body.data.id)!;
    expect(s.mecanico).toBe("Miguel y Chelo");
    expect(s.mecanicos.map((m: any) => [m.mecanico_id, m.texto, m.nombre])).toEqual([
      [ids.miguel, null, "Miguel"],
      [null, "Chelo", "Chelo"],
    ]);
    // las columnas viejas guardan el primero
    expect(s.mecanico_id).toBe(ids.miguel);
  });

  it("lo viejo sigue igual: un service con un solo mecánico (campos de siempre) se lee como una lista de uno", async () => {
    const r = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-09", km: 185_000, tipos: ["D"], mecanico_id: ids.miguel });
    const s = (await delCamion()).find((x) => x.id === r.body.data.id)!;
    expect(s.mecanico).toBe("Miguel");
    expect(s.mecanicos).toEqual([{ mecanico_id: ids.miguel, texto: null, nombre: "Miguel" }]);
    // y uno de antes de la 0068 (sin filas en la tabla nueva) también
    await base.db.prepare("DELETE FROM taller_service_mecanicos WHERE service_id = ?").bind(r.body.data.id).run();
    const sinFilas = (await delCamion()).find((x) => x.id === r.body.data.id)!;
    expect(sinFilas.mecanicos).toEqual([{ mecanico_id: ids.miguel, texto: null, nombre: "Miguel" }]);
    expect(sinFilas.mecanico).toBe("Miguel");
  });

  it("sin mecánico queda vacío; una lista con un mecánico que no existe o demasiados es 400", async () => {
    const r = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-09", km: 185_100, tipos: ["D"] });
    const s = (await delCamion()).find((x) => x.id === r.body.data.id)!;
    expect(s).toMatchObject({ mecanico: "", mecanicos: [] });
    expect((await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-09", km: 1, tipos: ["D"], mecanicos: [{ id: 9999 }] })).status).toBe(400);
    const muchos = Array.from({ length: 7 }, (_, i) => ({ texto: `M${i}` }));
    expect((await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-09", km: 1, tipos: ["D"], mecanicos: muchos })).status).toBe(400);
  });

  it("editar reemplaza la lista y borrar el service borra sus mecánicos", async () => {
    const c = await api("POST", "/taller/services", "mecanico", { truck_id: ids.camion, fecha: "2026-12-10", km: 186_000, tipos: ["D"], mecanicos: [{ texto: "Ana" }, { texto: "Beto" }] });
    const id = c.body.data.id;
    expect(await filasDeMecanicos(id)).toBe(2);
    const version = (await delCamion()).find((x) => x.id === id)!.version;
    const e = await api("PATCH", `/taller/services/${id}`, "mecanico", { truck_id: ids.camion, fecha: "2026-12-10", km: 186_000, tipos: ["D"], mecanicos: [{ id: ids.miguel }], version });
    expect(e.status).toBe(200);
    expect(await filasDeMecanicos(id)).toBe(1);
    expect((await delCamion()).find((x) => x.id === id)!.mecanico).toBe("Miguel");
    const v2 = (await delCamion()).find((x) => x.id === id)!.version;
    expect((await api("DELETE", `/taller/services/${id}?version=${v2}`, "mecanico")).status).toBe(200);
    expect(await filasDeMecanicos(id)).toBe(0);
  });

  it("borrar la reparación de la caja devuelve el líquido al stock", async () => {
    const rep = (await delCamion()).find((x) => x.items.some((i: any) => i.pieza === "Prensa y disco"))!;
    expect((await api("DELETE", `/taller/services/${rep.id}?version=${rep.version}`, "mecanico")).status).toBe(200);
    expect(await existencia()).toBe(20);
  });

  it("el lector mira los services (200) pero no los escribe (403)", async () => {
    expect((await api("GET", `/taller/services?truck_id=${ids.camion}`, "lector")).status).toBe(200);
    expect((await api("POST", "/taller/services", "lector", { truck_id: ids.camion, fecha: "2026-12-10", km: 1, tipos: ["CT"] })).status).toBe(403);
  });
});
