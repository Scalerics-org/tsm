import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";
import { engancharConIdentidad } from "./helpers/equipo-identidad";

/**
 * "Varias a la vez" (pedido de Raúl del 5/12), contra una D1 de verdad: sacar 4 y poner 4 nuevas iguales en UN batch, y un 409 a
 * mitad no deja nada escrito.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, mecanico: 0, encargado: 0, lector: 0 };
type Rol = "mecanico" | "encargado" | "lector";

async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.camion = (
    await base.db
      .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('VAR 0001', '', '', 0, 'SEMIREMOLQUE 3 EJES', 0, 120000, 0, 'disponible', 'remolque')")
      .run()
  ).meta.last_row_id as number;
  await engancharConIdentidad(base.db, ids.camion, 120000);
  ids.mecanico = await usuario("m@var.test", "mecanico");
  ids.encargado = await usuario("e@var.test", "encargado");
  ids.lector = await usuario("l@var.test", "lector");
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
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const todas = async () => (await api("GET", "/taller/cubiertas", "mecanico")).body.data as any[];
const puestas = async () => (await api("GET", `/taller/cubiertas?grupo=en_uso&truck_id=${ids.camion}`, "mecanico")).body.data as any[];
const visto = (c: any) => ({ id: c.id, version: c.version });

/** Cuatro cubiertas puestas en las posiciones 1 a 4. */
async function cargarEje(prefijo: string) {
  for (let p = 1; p <= 4; p++) {
    const r = await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.camion, posicion: p, fecha: "2026-06-01", km: 100_000, nueva: { modelo_id: 1, codigo: `${prefijo} ${p}` } });
    expect(r.status).toBe(200);
  }
  return (await puestas()).filter((c) => c.posicion <= 4);
}

describe("varias a la vez: sacar 4 y poner 4 nuevas en un solo paso", () => {
  it("el eje 1 sale a stock usada y entran 4 nuevas iguales, con código por rueda", async () => {
    const viejas = await cargarEje("OLD");
    const r = await api("POST", "/taller/cubiertas/varias", "mecanico", {
      truck_id: ids.camion,
      fecha: "2026-12-01",
      km: 120_000,
      sacar: { cubiertas: viejas.map(visto), destino: { tipo: "stock" } },
      poner: [1, 2, 3, 4].map((p) => ({ posicion: p, nueva: { modelo_id: 1, codigo: p === 3 ? "" : `NEW ${p}` } })),
    });
    expect(r.status).toBe(200);
    const despues = await todas();
    for (const v of viejas) expect(despues.find((c) => c.id === v.id)).toMatchObject({ estado: "stock_usada", truck_id: null, posicion: null, version: v.version + 1 });
    const nuevas = (await puestas()).filter((c) => c.posicion <= 4);
    expect(nuevas.map((c) => c.posicion)).toEqual([1, 2, 3, 4]);
    expect(nuevas.map((c) => c.codigo)).toEqual(["NEW 1", "NEW 2", null, "NEW 4"]);
    for (const n of nuevas) {
      expect(n.tramos.filter((t: any) => t.hasta == null)).toHaveLength(1);
      expect(n.tramos[0]).toMatchObject({ truck_id: ids.camion, desde: "2026-12-01", km_desde: 120_000 });
    }
    // Las viejas guardan su tramo cerrado con la misma fecha y km.
    const sacada = despues.find((c) => c.id === viejas[0].id);
    expect(sacada.tramos.find((t: any) => t.truck_id === ids.camion)).toMatchObject({ hasta: "2026-12-01", km_hasta: 120_000 });
  });

  it("un 409 a mitad no deja nada: si UNA cambió, no se guarda ninguna", async () => {
    const actuales = (await puestas()).filter((c) => c.posicion <= 4);
    const antes = await todas();
    // Otra persona toca la cubierta de la posición 3 después de que la vimos.
    const tocada = actuales.find((c) => c.posicion === 3);
    expect((await api("PATCH", `/taller/cubiertas/${tocada.id}`, "encargado", { version: tocada.version, obs: "la tocó otro" })).status).toBe(200);
    const r = await api("POST", "/taller/cubiertas/varias", "mecanico", {
      truck_id: ids.camion,
      fecha: "2026-12-02",
      km: 121_000,
      sacar: { cubiertas: actuales.map(visto), destino: { tipo: "baja", motivo: "fin_de_vida" } },
      poner: [1, 2, 3, 4].map((p) => ({ posicion: p, nueva: { modelo_id: 1, codigo: `ZZZ ${p}` } })),
    });
    expect(r.status).toBe(409);
    const despues = await todas();
    expect(despues).toHaveLength(antes.length); // no se creó ninguna
    for (const a of actuales.filter((c) => c.id !== tocada.id)) expect(despues.find((c) => c.id === a.id)).toMatchObject({ estado: "en_uso", version: a.version });
    expect(despues.some((c) => c.codigo?.startsWith("ZZZ"))).toBe(false);
  });

  it("sacar a baja con el mismo motivo para todas, y las posiciones quedan vacías", async () => {
    const actuales = (await puestas()).filter((c) => c.posicion <= 4);
    const r = await api("POST", "/taller/cubiertas/varias", "mecanico", {
      truck_id: ids.camion,
      fecha: "2026-12-03",
      km: 122_000,
      sacar: { cubiertas: actuales.map(visto), destino: { tipo: "baja", motivo: "fin_de_vida" } },
    });
    expect(r.status).toBe(200);
    const despues = await todas();
    for (const a of actuales) expect(despues.find((c) => c.id === a.id)).toMatchObject({ estado: "baja", motivo_baja: "fin_de_vida", fecha_baja: "2026-12-03" });
    expect((await puestas()).filter((c) => c.posicion <= 4)).toHaveLength(0);
  });

  it("poner cubiertas del stock elegidas una por una en posiciones vacías", async () => {
    const stock = (await todas()).filter((c) => c.estado === "stock_usada").slice(0, 2);
    expect(stock).toHaveLength(2);
    const r = await api("POST", "/taller/cubiertas/varias", "mecanico", {
      truck_id: ids.camion,
      fecha: "2026-12-04",
      km: 123_000,
      poner: [
        { posicion: 1, cubierta: visto(stock[0]) },
        { posicion: 2, cubierta: visto(stock[1]) },
      ],
    });
    expect(r.status).toBe(200);
    const p = await puestas();
    expect(p.find((c) => c.posicion === 1)?.id).toBe(stock[0].id);
    expect(p.find((c) => c.posicion === 2)?.id).toBe(stock[1].id);
  });

  it("rechazos: posición ocupada que no se saca, posición repetida, código repetido o ya usado, nada marcado", async () => {
    const hay = (await puestas()).find((c) => c.posicion === 1);
    const ocupada = await api("POST", "/taller/cubiertas/varias", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 123_500, poner: [{ posicion: 1, nueva: { modelo_id: 1 } }] });
    expect(ocupada.status).toBe(409);
    const repetida = await api("POST", "/taller/cubiertas/varias", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 123_500, poner: [{ posicion: 5, nueva: { modelo_id: 1 } }, { posicion: 5, nueva: { modelo_id: 1 } }] });
    expect(repetida.status).toBe(400);
    const igualCodigo = await api("POST", "/taller/cubiertas/varias", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 123_500, poner: [{ posicion: 5, nueva: { modelo_id: 1, codigo: "dup 1" } }, { posicion: 6, nueva: { modelo_id: 1, codigo: "DUP1" } }] });
    expect(igualCodigo.status).toBe(400);
    const yaExiste = await api("POST", "/taller/cubiertas/varias", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 123_500, poner: [{ posicion: 5, nueva: { modelo_id: 1, codigo: "NEW 1" } }] });
    expect(yaExiste.status).toBe(409);
    const nada = await api("POST", "/taller/cubiertas/varias", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 123_500 });
    expect(nada.status).toBe(400);
    const fuera = await api("POST", "/taller/cubiertas/varias", "mecanico", { truck_id: ids.camion, fecha: "2026-12-05", km: 123_500, poner: [{ posicion: 99, nueva: { modelo_id: 1 } }] });
    expect(fuera.status).toBe(400);
    expect((await puestas()).find((c) => c.posicion === 1)?.id).toBe(hay.id);
  });

  it("el lector no puede (403) y el encargado no manda precio: si lo manda, se ignora", async () => {
    expect((await api("POST", "/taller/cubiertas/varias", "lector", { truck_id: ids.camion, fecha: "2026-12-06", km: 124_000, poner: [{ posicion: 7, nueva: { modelo_id: 1 } }] })).status).toBe(403);
    const r = await api("POST", "/taller/cubiertas/varias", "encargado", { truck_id: ids.camion, fecha: "2026-12-06", km: 124_000, poner: [{ posicion: 7, nueva: { modelo_id: 1, codigo: "ENC 7", precio_usd: 999 } }] });
    expect(r.status).toBe(200);
    const fila = (await todas()).find((c) => c.codigo === "ENC 7");
    expect(fila.precio_usd ?? null).toBeNull();
  });
});
