import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";
import { engancharConIdentidad } from "./helpers/equipo-identidad";

/**
 * El color por eje (pedido de Raúl del 5/12), contra una D1 de verdad: el servidor mide cada cubierta con los límites del eje de su
 * posición (tracción 150.000 / 170.000; dirección, levante y remolques 100.000 / 140.000) y devuelve el color y la clase.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { tractor: 0, remolque: 0, mecanico: 0 };

async function vehiculo(plate: string, km: number, tipo: string, clase: string, disposicion: string | null) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase, disposicion_taller) VALUES (?, '', '', 0, ?, 0, ?, 0, 'disponible', ?, ?)")
    .bind(plate, tipo, km, clase, disposicion)
    .run();
  const id = r.meta.last_row_id as number;
  if (clase === "remolque") await engancharConIdentidad(base.db, id, km);
  return id;
}

beforeAll(async () => {
  base = await baseReal();
  ids.tractor = await vehiculo("VID 0001", 160_000, "CAMION TRACTOR", "camion", "tractor");
  ids.remolque = await vehiculo("VID 0002", 160_000, "SEMIREMOLQUE 3 EJES", "remolque", null);
  ids.mecanico = (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('m@vid.test', 'x', 'm', 'mecanico')").run()).meta.last_row_id as number;
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

async function api(method: string, url: string, json?: unknown) {
  const token = await signToken({ id: ids.mecanico, name: "m", role: "mecanico", driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

async function poner(truck: number, posicion: number, codigo: string, kmPrevios = 0) {
  const r = await api("POST", "/taller/cubiertas/poner", { truck_id: truck, posicion, fecha: "2026-06-01", km: 160_000, nueva: { modelo_id: 1, codigo, km_previos: kmPrevios } });
  expect(r.status).toBe(200);
  const puestas = (await api("GET", `/taller/cubiertas?grupo=en_uso&truck_id=${truck}`)).body.data as any[];
  return puestas.find((c) => c.posicion === posicion);
}

describe("el color que devuelve el servidor, según el eje", () => {
  it("con 160.000 km en el tractor: la tracción (pos. 3) amarilla; la dirección (pos. 1) y el levante (pos. 7) rojas", async () => {
    const traccion = await poner(ids.tractor, 3, "VID 3", 160_000);
    const direccion = await poner(ids.tractor, 1, "VID 1", 160_000);
    const levante = await poner(ids.tractor, 7, "VID 7", 160_000);
    expect([traccion.color, traccion.clase]).toEqual(["ambar", "traccion"]);
    expect([direccion.color, direccion.clase]).toEqual(["rojo", "resto"]);
    expect([levante.color, levante.clase]).toEqual(["rojo", "resto"]);
  });

  it("en el semirremolque todas las posiciones son 'resto': 110.000 km es amarillo", async () => {
    const c = await poner(ids.remolque, 1, "VID R1", 110_000);
    expect([c.color, c.clase, c.km_recorridos]).toEqual(["ambar", "resto", 110_000]);
  });

  it("los tramos cerrados traen el color con el que salieron, y la que va al stock queda con ese color", async () => {
    const c = await poner(ids.tractor, 4, "VID 4", 100_000); // 100.000 en tracción: verde
    // Se la saca al stock a los 160.000 km del tacógrafo: 100.000 + 160.000 − 160.000 (entró a 160.000) = 100.000 → verde.
    const sacada = await api("POST", "/taller/cubiertas/sacar", { cubierta: { id: c.id, version: c.version }, fecha: "2026-07-01", km: 160_000 });
    expect(sacada.status).toBe(200);
    const despues = (await api("GET", `/taller/cubiertas/${c.id}`)).body.data;
    expect(despues.estado).toBe("stock_usada");
    const cerrado = despues.tramos.find((t: any) => t.truck_id != null && t.hasta != null);
    expect([cerrado.clase, cerrado.color_al_salir]).toEqual(["traccion", "verde"]);
    expect([despues.color, despues.clase]).toEqual(["verde", "traccion"]);
  });
});
