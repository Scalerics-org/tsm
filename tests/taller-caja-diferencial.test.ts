import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { insumoQueCorresponde, sirvePara, type Insumo } from "../shared/taller/insumos";
import { PIEZA, SECCION } from "../shared/taller/tipos-de-service";
import { costoEstimado } from "../shared/taller/costo-mantenimiento";
import { TambienSirvePara, otrosTiposPosibles, textoDeTiposExtra } from "../src/features/taller/TambienSirvePara";
import { baseReal } from "./helpers/d1-real";

/** Un mismo modelo para caja y diferencial (SCAL-314, punto 4). */

const insumo = (id: number, tipo: string, o: Partial<Insumo> = {}): Insumo => ({ id, clase: "filtro", tipo, marca: "Mann", modelo: `W${id}`, unidad: "u", activo: true, existencia: 5, ...o });

describe("sirvePara e insumoQueCorresponde", () => {
  it("un modelo de caja con diferencial como tipo extra se elige para los dos", () => {
    const w = insumo(9, "caja", { tipos_extra: ["diferencial"] });
    expect(sirvePara(w, "caja")).toBe(true);
    expect(sirvePara(w, "diferencial")).toBe(true);
    expect(sirvePara(w, "cabina")).toBe(false);
    expect(sirvePara(insumo(1, "caja"), "diferencial")).toBe(false);
  });
  it("la pieza de diferencial encuentra el modelo de caja asignado al camión", () => {
    const w = insumo(9, "caja", { tipos_extra: ["diferencial"] });
    expect(insumoQueCorresponde(PIEZA.filtroDiferencial, { diferencial: 9 }, [w, insumo(2, "diferencial")])?.id).toBe(9);
    expect(insumoQueCorresponde(PIEZA.filtroCaja, { caja: 9 }, [w])?.id).toBe(9);
  });
  it("si es el único modelo activo del tipo (principal o extra), se sugiere solo", () => {
    expect(insumoQueCorresponde(PIEZA.filtroDiferencial, {}, [insumo(9, "caja", { tipos_extra: ["diferencial"] })])?.id).toBe(9);
  });
});

describe("pantalla: «También sirve para…»", () => {
  it("sólo caja y diferencial se pueden compartir", () => {
    expect(otrosTiposPosibles({ tipo: "caja" })).toEqual(["diferencial"]);
    expect(otrosTiposPosibles({ tipo: "diferencial" })).toEqual(["caja"]);
    expect(otrosTiposPosibles({ tipo: "cabina" })).toEqual([]);
  });
  it("el texto de la tarjeta lo dice, y no dice nada si no hay otros tipos", () => {
    expect(textoDeTiposExtra({ tipos_extra: ["diferencial"] })).toBe("También sirve para: Filtro de diferencial");
    expect(textoDeTiposExtra({ tipos_extra: [] })).toBeNull();
    expect(textoDeTiposExtra({})).toBeNull();
  });
  it("el formulario trae la casilla del otro tipo, marcada si ya lo sirve", () => {
    const html = renderToStaticMarkup(createElement(TambienSirvePara, { insumo: insumo(9, "caja", { tipos_extra: ["diferencial"] }), onListo: () => undefined }));
    expect(html).toContain('data-tipo-extra="diferencial"');
    expect(html).toContain("checked");
    expect(html).toContain("También sirve para: Filtro de diferencial");
  });
});

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, t3: 0, mecanico: 0, lector: 0 };

async function api(method: string, url: string, json?: unknown, role = "mecanico") {
  const token = await signToken({ id: role === "lector" ? ids.lector : ids.mecanico, name: "m", role, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
const camion = async (plate: string) =>
  (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION CHICO', 0, 10000, 0, 'disponible', 'camion')").bind(plate).run()).meta.last_row_id as number;
const crear = async (tipo: string, modelo: string) => (await api("POST", "/taller/insumos", { tipo, marca: "", modelo })).body.data as Insumo;
const compra = (id: number, cantidad: number, precio_usd?: number) => api("POST", `/taller/insumos/${id}/movimientos`, { tipo: "compra", cantidad, fecha: "2026-12-01", ...(precio_usd != null ? { precio_usd } : {}) });
const detalle = async (id: number) => ((await api("GET", "/taller/insumos")).body.data as Insumo[]).find((i) => i.id === id)!;

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await camion("CAD 0001");
  ids.t2 = await camion("CAD 0002");
  ids.t3 = await camion("CAD 0003");
  ids.mecanico = (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('m@cad.test', 'x', 'm', 'mecanico')").run()).meta.last_row_id as number;
  ids.lector = (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('l@cad.test', 'x', 'l', 'lector')").run()).meta.last_row_id as number;
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("API: un modelo para caja y diferencial", () => {
  it("se marca que también sirve para el diferencial y vuelve en el listado", async () => {
    const w = await crear("caja", "W9023/1");
    expect(w.tipos_extra ?? []).toEqual([]);
    const r = await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["diferencial"] });
    expect(r.status).toBe(200);
    expect(r.body.data.tipos_extra).toEqual(["diferencial"]);
    expect((await detalle(w.id)).tipos_extra).toEqual(["diferencial"]);
  });

  it("sólo se aceptan los tipos que se pueden compartir", async () => {
    const f = await crear("cabina", "CAB-1");
    expect((await api("PATCH", `/taller/insumos/${f.id}`, { tipos_extra: ["diferencial"] })).status).toBe(400);
    const w = await crear("caja", "W-X");
    expect((await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["cabina"] })).status).toBe(400);
    expect((await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: "diferencial" })).status).toBe(400);
    expect((await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: [7] })).status).toBe(400);
  });

  it("el lector no puede marcarlo", async () => {
    const w = await crear("caja", "W-L");
    expect((await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["diferencial"] }, "lector")).status).toBe(403);
  });

  it("un camión puede usar el mismo modelo en caja y en diferencial; sin marcarlo, no", async () => {
    const w = await crear("caja", "W-ASIG");
    const sin = await api("PUT", `/taller/camiones/${ids.t1}/insumos`, { asignaciones: [{ tipo: "diferencial", insumo_id: w.id }] });
    expect(sin.status).toBe(400);
    await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["diferencial"] });
    const con = await api("PUT", `/taller/camiones/${ids.t1}/insumos`, { asignaciones: [{ tipo: "caja", insumo_id: w.id }, { tipo: "diferencial", insumo_id: w.id }] });
    expect(con.status).toBe(200);
    expect(con.body.data.filter((a: any) => a.insumo_id === w.id).map((a: any) => a.tipo).sort()).toEqual(["caja", "diferencial"]);
  });

  it("no se puede sacar el tipo extra mientras un camión lo use así", async () => {
    const w = await crear("caja", "W-ENUSO");
    await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["diferencial"] });
    await api("PUT", `/taller/camiones/${ids.t2}/insumos`, { asignaciones: [{ tipo: "diferencial", insumo_id: w.id }] });
    const r = await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: [] });
    expect(r.status).toBe(400);
    expect(r.body.error ?? r.body.message ?? "").toContain("Filtro de diferencial");
    await api("PUT", `/taller/camiones/${ids.t2}/insumos`, { asignaciones: [{ tipo: "diferencial", insumo_id: null }] });
    expect((await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: [] })).status).toBe(200);
  });

  it("un service con filtro de caja y de diferencial del mismo modelo descuenta 2 del mismo stock, y el costo cuenta el precio por cada uso", async () => {
    const w = await crear("caja", "W-SERV");
    await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["diferencial"] });
    await compra(w.id, 10, 30);
    const item = (pieza: string) => ({ seccion: SECCION.filtros, pieza, accion: "nuevo", insumo_id: w.id, cantidad: 1 });
    const s = await api("POST", "/taller/services", { truck_id: ids.t3, fecha: "2026-12-06", km: 10000, tipos: ["C"], items: [item(PIEZA.filtroCaja), item(PIEZA.filtroDiferencial)] });
    expect(s.status).toBe(201);
    expect((await detalle(w.id)).existencia).toBe(8);
    expect((await api("GET", `/taller/services/${s.body.data.id}`)).body.data.costo).toMatchObject({ usd: 60, usos: 2 });
  });

  it("el costo estimado por km cuenta el precio una vez por uso", () => {
    const e = costoEstimado(
      [{ fecha: "2026-06-01", km: 10_000, tipos: "C", items: [{ insumo_id: 9, cantidad: 1, pieza: PIEZA.filtroCaja }, { insumo_id: 9, cantidad: 1, pieza: PIEZA.filtroDiferencial }] }],
      10_000,
      [{ id: 9, tipo: "caja", precio_usd: 30 }],
    );
    expect(e.usd).toBe(60);
  });

  it("«Matrículas» por tipo: guardar las de caja no borra las de diferencial, y al revés", async () => {
    const w = await crear("caja", "W-MATR");
    await api("PATCH", `/taller/insumos/${w.id}`, { tipos_extra: ["diferencial"] });
    const asign = async () => ((await api("GET", "/taller/asignaciones")).body.data as any[]).filter((a) => a.insumo_id === w.id).map((a) => `${a.truck_id}:${a.tipo}`).sort();
    // t1 y t2 lo usan como diferencial; t3 como caja.
    expect((await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t1, ids.t2], tipo: "diferencial" })).status).toBe(200);
    expect((await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t3] })).status).toBe(200);
    expect(await asign()).toEqual([`${ids.t1}:diferencial`, `${ids.t2}:diferencial`, `${ids.t3}:caja`].sort());
    // Guardar la lista de caja vacía (sin tipo = el principal) NO toca las de diferencial.
    await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [] });
    expect(await asign()).toEqual([`${ids.t1}:diferencial`, `${ids.t2}:diferencial`].sort());
    // Y guardar las de diferencial con otra lista no toca las de caja.
    await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t3] });
    await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t1], tipo: "diferencial" });
    expect(await asign()).toEqual([`${ids.t1}:diferencial`, `${ids.t3}:caja`].sort());
  });

  it("«Matrículas» rechaza un tipo para el que el modelo no sirve", async () => {
    const w = await crear("caja", "W-NOSIRVE");
    expect((await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t1], tipo: "diferencial" })).status).toBe(400);
    expect((await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t1], tipo: "cabina" })).status).toBe(400);
    expect((await api("PUT", `/taller/insumos/${w.id}/camiones`, { truck_ids: [ids.t1], tipo: 7 })).status).toBe(400);
  });
});
