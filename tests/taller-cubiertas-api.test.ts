import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { ROLES } from "@shared/domain";
import { baseReal } from "./helpers/d1-real";
import { formaDelCodigo } from "../shared/taller/codigo-cubierta";
import * as repo from "../api/repos/taller-cubiertas";
import { ErrorDePlan, planearMovimiento, planearPoner } from "../shared/taller/cubiertas-plan";

/**
 * Las cubiertas del Taller contra una D1 de verdad con TODAS las migraciones: el candado, los índices únicos y el batch son lo
 * que se prueba, y con un fake pasarían igual aunque estuvieran mal escritos.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, mont: 0, admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";

async function insertarVehiculo(plate: string, type: string, clase: string, km: number) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, ?, 0, ?, 0, 'disponible', ?)")
    .bind(plate, type, km, clase)
    .run();
  return r.meta.last_row_id as number;
}
async function insertarUsuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await insertarVehiculo("TAL 0001", "TRACTOR DOBLE EJE", "camion", 50_000);
  ids.t2 = await insertarVehiculo("TAL 0002", "CAMION CHICO", "camion", 80_000);
  ids.mont = await insertarVehiculo("TAL 0003", "Montacargas", "montacargas", 0);
  ids.admin = await insertarUsuario("a@taller.test", "admin");
  ids.encargado = await insertarUsuario("e@taller.test", "encargado");
  ids.mecanico = await insertarUsuario("m@taller.test", "mecanico");
  ids.lector = await insertarUsuario("l@taller.test", "lector");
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

const todas = async (query = "") => (await api("GET", `/taller/cubiertas${query}`, "mecanico")).body.data as any[];
/** Los códigos se guardan en su forma prolija ("1001" → "TSM 1001"): se busca igual que se guardó. */
const porCodigo = async (codigo: string) => (await todas()).find((c) => c.codigo === formaDelCodigo(codigo).mostrar);
const visto = (c: any) => ({ id: c.id, version: c.version });
const FECHA = "2026-12-10";

describe("el alta de una compra, con códigos en rango", () => {
  it("carga 40 cubiertas del 1001 al 1040, todas en el stock, cada una con su tramo de stock abierto", async () => {
    const codigos = Array.from({ length: 40 }, (_, i) => String(1001 + i));
    const r = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 2, fecha: "2026-12-05", proveedor: "Michelin", codigos });
    expect(r.status).toBe(201);
    expect(r.body.data.cargadas).toBe(40);
    const stock = await todas("?grupo=stock");
    expect(stock.filter((c) => /^TSM 10\d\d$/.test(c.codigo))).toHaveLength(40);
    const una = await porCodigo("1001");
    expect(una).toMatchObject({ estado: "stock_nueva", modelo_id: 2, proveedor: "Michelin", comprada_el: "2026-12-05", version: 1 });
    expect(una.tramos).toEqual([expect.objectContaining({ truck_id: null, desde: "2026-12-05", hasta: null })]);
  });

  it("un código repetido es 409 con un mensaje claro y no deja NADA cargado a medias", async () => {
    const antes = (await todas()).length;
    const r = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-06", codigos: ["2001", "1005", "2002"] });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("1005");
    expect((await todas()).length).toBe(antes);
    expect(await porCodigo("2001")).toBeUndefined();
  });

  it("el repetido se detecta sin distinguir mayúsculas, y también el repetido adentro de la misma compra", async () => {
    await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-06", codigos: ["N-77"] });
    expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-06", codigos: ["n-77"] })).status).toBe(409);
    expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-06", codigos: ["X-1", "x-1"] })).status).toBe(400);
  });

  it("una compra sin códigos (sólo cantidad) crea cubiertas sin número que no chocan entre sí", async () => {
    const r = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 3, fecha: "2026-12-06", estado: "usada", codigos: [null, "", null] });
    expect(r.status).toBe(201);
    const sinCodigo = (await todas("?grupo=stock")).filter((c) => c.codigo == null && c.modelo_id === 3);
    expect(sinCodigo).toHaveLength(3);
    expect(sinCodigo[0].estado).toBe("stock_usada");
  });

  it("modelo inexistente o fecha mal: 400", async () => {
    expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 999, fecha: "2026-12-06", codigos: ["Q"] })).status).toBe(400);
    expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "ayer", codigos: ["Q"] })).status).toBe(400);
  });
});

describe("poner, mover, rotar, sacar y dar de baja", () => {
  it("poner una del stock en una posición vacía: queda en uso, con el odómetro actual por defecto, y su tramo de stock se cierra", async () => {
    const s = await porCodigo("1001");
    const r = await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.t1, posicion: 1, fecha: FECHA, cubierta: visto(s) });
    expect(r.status).toBe(200);
    const c = await porCodigo("1001");
    expect(c).toMatchObject({ estado: "en_uso", truck_id: ids.t1, posicion: 1, km_inicial: 50_000, version: 2, km_recorridos: 0, color: "verde" });
    expect(c.tramos).toHaveLength(2);
    expect(c.tramos[0]).toMatchObject({ truck_id: null, hasta: FECHA, motivo: expect.stringContaining("Colocada en TAL 0001") });
    expect(c.tramos[1]).toMatchObject({ truck_id: ids.t1, posicion: 1, hasta: null, km_desde: 50_000 });
  });

  it("la carga inicial: una cubierta que no está cargada se pone directo, con su km aproximado de colocación", async () => {
    const r = await api("POST", "/taller/cubiertas/poner", "mecanico", {
      truck_id: ids.t1,
      posicion: 2,
      fecha: "2026-06-01",
      km: 38_000,
      nueva: { modelo_id: 1, codigo: "VIEJA-1", obs: "ya estaba" },
    });
    expect(r.status).toBe(200);
    const c = await porCodigo("VIEJA 1");
    expect(c).toMatchObject({ estado: "en_uso", posicion: 2, km_inicial: 38_000, km_recorridos: 12_000, obs: "ya estaba" });
    expect(c.created_at).toBeTruthy();
  });

  it("poner en una posición ocupada es 409; en una que no existe, 400; con km negativo, 400; en un montacargas, 400", async () => {
    const s = await porCodigo("1002");
    const poner = (extra: object) => api("POST", "/taller/cubiertas/poner", "mecanico", { fecha: FECHA, cubierta: visto(s), ...extra });
    expect((await poner({ truck_id: ids.t1, posicion: 1 })).status).toBe(409);
    expect((await poner({ truck_id: ids.t1, posicion: 99 })).status).toBe(400);
    expect((await poner({ truck_id: ids.t1, posicion: 3, km: -4 })).status).toBe(400);
    expect((await poner({ truck_id: ids.mont, posicion: 1 })).status).toBe(400);
    expect((await poner({ truck_id: 987654, posicion: 1 })).status).toBe(404);
  });

  it("mover a otro camión con intercambio: cada una cierra contra su tacógrafo y el recorrido queda por tramos", async () => {
    const s = await porCodigo("1003");
    await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.t2, posicion: 1, fecha: FECHA, cubierta: visto(s) });
    const a = await porCodigo("1001"); // en TAL 0001 pos 1
    const b = await porCodigo("1003"); // en TAL 0002 pos 1
    const r = await api("POST", "/taller/cubiertas/mover", "mecanico", {
      cubierta: visto(a),
      fecha: "2026-12-12",
      km: 51_000,
      obs: "rotación entre camiones",
      destino: { tipo: "mover", truck_id: ids.t2, posicion: 1, ocupante: visto(b), ocupada: "intercambio" },
    });
    expect(r.status).toBe(200);
    const a2 = await porCodigo("1001");
    const b2 = await porCodigo("1003");
    expect(a2).toMatchObject({ truck_id: ids.t2, posicion: 1, km_inicial: 80_000, version: 3 });
    expect(b2).toMatchObject({ truck_id: ids.t1, posicion: 1, km_inicial: 51_000, version: 3 });
    // A recorrió 1.000 km en TAL 0001 (50.000 → 51.000) y recién entró a TAL 0002.
    expect(a2.km_recorridos).toBe(1_000);
    expect(a2.tramos.map((t: any) => [t.truck_id, t.hasta === null ? "abierto" : "cerrado"])).toEqual([
      [null, "cerrado"],
      [ids.t1, "cerrado"],
      [ids.t2, "abierto"],
    ]);
    expect(a2.tramos[1].motivo).toBe("Movida a la posición 1 de TAL 0002 · rotación entre camiones");
  });

  it("una cubierta que pasó por dos camiones: su km total es la suma de los tramos y se ve el recorrido", async () => {
    const a = await porCodigo("1001");
    const r = await api("GET", `/taller/cubiertas/${a.id}`, "mecanico");
    expect(r.status).toBe(200);
    expect(r.body.data.tramos.filter((t: any) => t.truck_id != null)).toHaveLength(2);
    expect(r.body.data.km_recorridos).toBe(1_000);
  });

  it("rotar intercambia dos posiciones del mismo camión", async () => {
    const x = await porCodigo("VIEJA 1"); // pos 2 de t1
    const y = await porCodigo("1003"); // pos 1 de t1
    const r = await api("POST", "/taller/cubiertas/rotar", "mecanico", { truck_id: ids.t1, a: visto(x), b: visto(y), fecha: FECHA, km: 52_000 });
    expect(r.status).toBe(200);
    expect(await porCodigo("VIEJA 1")).toMatchObject({ truck_id: ids.t1, posicion: 1 });
    expect(await porCodigo("1003")).toMatchObject({ truck_id: ids.t1, posicion: 2 });
  });

  it("sacar a stock usada deja la cubierta en el stock, con la posición libre y el km del camión en el tramo cerrado", async () => {
    const c = await porCodigo("VIEJA 1");
    const r = await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: visto(c), fecha: FECHA, km: 53_000 });
    expect(r.status).toBe(200);
    const d = await porCodigo("VIEJA 1");
    expect(d).toMatchObject({ estado: "stock_usada", truck_id: null, posicion: null });
    expect(d.tramos.at(-1)).toMatchObject({ truck_id: null, hasta: null });
    expect(d.km_recorridos).toBe(15_000);
  });

  it("dar de baja con motivo; sin motivo válido es 400; la baja ya no se mueve", async () => {
    const c = await porCodigo("1003");
    const sinMotivo = await api("POST", "/taller/cubiertas/baja", "mecanico", { cubierta: visto(c), fecha: FECHA, km: 53_000, motivo: "porque sí" });
    expect(sinMotivo.status).toBe(400);
    const r = await api("POST", "/taller/cubiertas/baja", "mecanico", { cubierta: visto(c), fecha: FECHA, km: 53_000, motivo: "objeto", obs: "clavo" });
    expect(r.status).toBe(200);
    const d = await porCodigo("1003");
    expect(d).toMatchObject({ estado: "baja", motivo_baja: "objeto", fecha_baja: FECHA, truck_id: null });
    expect(d.tramos.every((t: any) => t.hasta != null)).toBe(true);
    const otraVez = await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: visto(d), fecha: FECHA });
    expect(otraVez.status).toBe(409);
    expect((await todas("?grupo=baja")).map((x) => x.codigo)).toContain("TSM 1003");
  });

  it("al sacar una se puede poner otra del stock en su lugar, todo en un solo pedido", async () => {
    const enUso = (await todas("?grupo=en_uso"))[0]; // la 1001, en TAL 0002 (odómetro 80.000)
    const repuesto = await porCodigo("1004");
    const r = await api("POST", "/taller/cubiertas/sacar", "mecanico", {
      cubierta: visto(enUso),
      fecha: FECHA,
      reemplazo: { tipo: "stock", cubierta: visto(repuesto) },
    });
    expect(r.status).toBe(200);
    expect(await porCodigo("1004")).toMatchObject({ estado: "en_uso", truck_id: ids.t2, posicion: enUso.posicion, km_inicial: 80_000 });
    expect(await porCodigo("1001")).toMatchObject({ estado: "stock_usada" });
  });

  it("un km menor al de colocación se guarda y avisa", async () => {
    const c = (await todas("?grupo=en_uso"))[0]; // la 1004, colocada a los 80.000 km
    const r = await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: visto(c), fecha: FECHA, km: 10 });
    expect(r.status).toBe(200);
    expect(r.body.data.avisos[0]).toMatch(/menor/);
  });

  it("balanceo: queda anotado con el km del camión", async () => {
    const s = await porCodigo("1004");
    await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.t2, posicion: 1, fecha: FECHA, cubierta: visto(s) });
    const c = (await todas("?grupo=en_uso"))[0];
    const r = await api("POST", `/taller/cubiertas/${c.id}/balanceos`, "mecanico", { fecha: FECHA });
    expect(r.status).toBe(201);
    const d = (await api("GET", `/taller/cubiertas/${c.id}`, "mecanico")).body.data;
    expect(d.balanceos).toEqual([expect.objectContaining({ fecha: FECHA, km: 80_000 })]);
  });
});

describe("el control de concurrencia", () => {
  it("dos movimientos de la misma cubierta con la misma versión: el primero entra y el segundo recibe 409 sin pisar nada", async () => {
    const c = await porCodigo("1005");
    await api("POST", "/taller/cubiertas/poner", "admin", { truck_id: ids.t2, posicion: 5, fecha: FECHA, cubierta: visto(c) });
    const vista = visto(await porCodigo("1005")); // las dos personas ven la misma versión
    const primero = await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: vista, fecha: FECHA, km: 80_500 });
    const segundo = await api("POST", "/taller/cubiertas/baja", "encargado", { cubierta: vista, fecha: FECHA, km: 80_500, motivo: "fin_de_vida" });
    expect(primero.status).toBe(200);
    expect(segundo.status).toBe(409);
    expect(segundo.body.error).toMatch(/recargá/);
    expect(await porCodigo("1005")).toMatchObject({ estado: "stock_usada", version: 3 });
  });

  it("el candado de la base lo frena aunque el planificador no se haya enterado (la carrera de verdad)", async () => {
    const x = await porCodigo("1006");
    await api("POST", "/taller/cubiertas/poner", "admin", { truck_id: ids.t2, posicion: 6, fecha: FECHA, cubierta: visto(x) });
    // Dos personas leen el mismo estado y planean cada una por su lado…
    const { estado } = await repo.estadoParaPlanear(base.db);
    const vista = visto(await porCodigo("1006"));
    const planA = planearMovimiento(estado, { cubierta: vista, km: 80_100, fecha: FECHA, destino: { tipo: "stock" } });
    const planB = planearMovimiento(estado, { cubierta: vista, km: 80_100, fecha: FECHA, destino: { tipo: "baja", motivo: "fin_de_vida" } });
    // …y el segundo batch llega con el estado viejo.
    await repo.ejecutarPlan(base.db, planA, ids.mecanico);
    await expect(repo.ejecutarPlan(base.db, planB, ids.encargado)).rejects.toBeInstanceOf(ErrorDePlan);
    await expect(repo.ejecutarPlan(base.db, planB, ids.encargado)).rejects.toMatchObject({ estado: 409 });
    expect(await porCodigo("1006")).toMatchObject({ estado: "stock_usada" });
    expect((await base.db.prepare("SELECT COUNT(*) AS n FROM taller_candado").first<any>()).n).toBe(0);
  });

  it("dos personas ponen cubiertas distintas en la MISMA posición vacía: gana una, la otra recibe 409 y no queda nada a medias", async () => {
    const [p, q] = [await porCodigo("1007"), await porCodigo("1008")];
    const { estado } = await repo.estadoParaPlanear(base.db);
    const planP = planearPoner(estado, { truck_id: ids.t1, posicion: 9, fecha: FECHA, km: 80_000, cubierta: visto(p) });
    const planQ = planearPoner(estado, { truck_id: ids.t1, posicion: 9, fecha: FECHA, km: 80_000, cubierta: visto(q) });
    await repo.ejecutarPlan(base.db, planP, ids.mecanico);
    await expect(repo.ejecutarPlan(base.db, planQ, ids.mecanico)).rejects.toMatchObject({ estado: 409 });
    expect(await porCodigo("1007")).toMatchObject({ estado: "en_uso", posicion: 9 });
    const qd = await porCodigo("1008");
    expect(qd).toMatchObject({ estado: "stock_nueva", version: 1 });
    expect(qd.tramos).toHaveLength(1);
    expect(qd.tramos[0].hasta).toBeNull();
  });

  it("si el destino se ocupó mientras tanto, mover recibe 409", async () => {
    const [a, b] = [await porCodigo("1009"), await porCodigo("1010")];
    await api("POST", "/taller/cubiertas/poner", "admin", { truck_id: ids.t2, posicion: 3, fecha: FECHA, cubierta: visto(a) });
    const r = await api("POST", "/taller/cubiertas/poner", "admin", { truck_id: ids.t2, posicion: 3, fecha: FECHA, cubierta: visto(b) });
    expect(r.status).toBe(409);
    const mover = await api("POST", "/taller/cubiertas/mover", "admin", {
      cubierta: visto(await porCodigo("1009")),
      fecha: FECHA,
      km: 80_200,
      destino: { tipo: "mover", truck_id: ids.t2, posicion: 4, ocupante: { id: b.id, version: 1 } },
    });
    expect(mover.status).toBe(409);
  });
});

describe("editar y sacar del stock", () => {
  it("corregir el código con la versión vieja es 409; con la versión vista, entra, y un código ajeno es 409", async () => {
    const c = await porCodigo("1011");
    const viejo = await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version + 5, codigo: "1011-B" });
    expect(viejo.status).toBe(409);
    const ajeno = await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, codigo: "1012" });
    expect(ajeno.status).toBe(409);
    const bien = await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, codigo: "1011-B", obs: "revisada", estado: "stock_usada" });
    expect(bien.status).toBe(200);
    expect(await porCodigo("1011-B")).toMatchObject({ obs: "revisada", estado: "stock_usada", version: c.version + 1 });
  });

  it("sacar del stock una que nunca se usó sí; una con recorrido, no", async () => {
    const nunca = await porCodigo("1012");
    expect((await api("DELETE", `/taller/cubiertas/${nunca.id}?version=${nunca.version}`, "mecanico")).status).toBe(200);
    expect(await porCodigo("1012")).toBeUndefined();
    const usada = await porCodigo("VIEJA 1");
    const r = await api("DELETE", `/taller/cubiertas/${usada.id}?version=${usada.version}`, "mecanico");
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/baja/);
  });
});

describe("modelos", () => {
  it("se pueden agregar y editar", async () => {
    const nuevo = await api("POST", "/taller/modelos", "mecanico", { nombre: "Continental HDR", medida: "315/70 R22.5" });
    expect(nuevo.status).toBe(201);
    const editado = await api("PATCH", `/taller/modelos/${nuevo.body.data.id}`, "mecanico", { medida: "295/80 R22.5", activo: false });
    expect(editado.body.data).toMatchObject({ nombre: "Continental HDR", medida: "295/80 R22.5", activo: 0 });
    expect((await api("POST", "/taller/modelos", "mecanico", { nombre: "  " })).status).toBe(400);
    const lista = (await api("GET", "/taller/modelos", "mecanico")).body.data;
    expect(lista.length).toBeGreaterThanOrEqual(5);
  });
});

describe("permisos", () => {
  it("el administrador, el encargado y el mecánico leen y escriben; el lector no entra a ninguna", async () => {
    for (const rol of ["admin", "encargado", "mecanico"] as Rol[]) {
      expect((await api("GET", "/taller/cubiertas", rol)).status, rol).toBe(200);
      expect((await api("GET", "/taller/modelos", rol)).status, rol).toBe(200);
    }
    for (const [metodo, url] of [
      ["GET", "/taller/cubiertas"],
      ["GET", "/taller/modelos"],
      ["POST", "/taller/cubiertas/compras"],
      ["POST", "/taller/cubiertas/poner"],
      ["POST", "/taller/cubiertas/mover"],
      ["POST", "/taller/cubiertas/rotar"],
    ] as const) {
      expect((await api(metodo, url, "lector", {})).status, `${metodo} ${url}`).toBe(403);
    }
  });

  it("el tipo de vehículo lo elige la oficina, no el mecánico", async () => {
    expect((await api("PUT", `/trucks/${ids.t2}/disposicion`, "mecanico", { disposicion_taller: "doble-eje" })).status).toBe(403);
    expect((await api("PUT", `/trucks/${ids.t2}/disposicion`, "lector", { disposicion_taller: "doble-eje" })).status).toBe(403);
  });
});

describe("el tipo de vehículo de un camión", () => {
  it("el admin y el encargado lo eligen; con null vuelve a deducirse del texto", async () => {
    const r = await api("PUT", `/trucks/${ids.t1}/disposicion`, "admin", { disposicion_taller: "tractor" });
    expect(r.status).toBe(200);
    expect(r.body.data.disposicion_taller).toBe("tractor");
    expect((await api("GET", "/trucks", "encargado")).body.data.find((t: any) => t.id === ids.t1).disposicion_taller).toBe("tractor");
    expect((await api("PUT", `/trucks/${ids.t1}/disposicion`, "encargado", { disposicion_taller: null })).body.data.disposicion_taller).toBeNull();
  });

  it("un tipo que no existe es 400, un camión que no existe es 404 y el montacargas no lleva tipo", async () => {
    expect((await api("PUT", `/trucks/${ids.t1}/disposicion`, "admin", { disposicion_taller: "nave-espacial" })).status).toBe(400);
    expect((await api("PUT", "/trucks/987654/disposicion", "admin", { disposicion_taller: "tractor" })).status).toBe(404);
    expect((await api("PUT", `/trucks/${ids.mont}/disposicion`, "admin", { disposicion_taller: "tractor" })).status).toBe(400);
  });

  it("no deja pasar a un tipo con menos posiciones si hay cubiertas colocadas más allá", async () => {
    // t1 (tractor, 10 posiciones) tiene la 1007 en la posición 9: "camion-chico" sólo tiene 6.
    const r = await api("PUT", `/trucks/${ids.t1}/disposicion`, "admin", { disposicion_taller: "camion-chico" });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/posiciones que ese tipo no tiene/);
  });

  it("las posiciones de un camión salen del tipo elegido: con un tipo de 2 ejes no se pone en la posición 9", async () => {
    // t2 se deduce del texto («CAMION CHICO», 6 posiciones): la 9 no existe. Si la oficina le elige un tractor, sí.
    const libre = (await todas("?grupo=stock"))[0];
    const poner = () => api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.t2, posicion: 9, fecha: FECHA, cubierta: visto(libre) });
    expect((await poner()).status).toBe(400);
    expect((await api("PUT", `/trucks/${ids.t2}/disposicion`, "admin", { disposicion_taller: "tractor" })).status).toBe(200);
    expect((await poner()).status).toBe(200);
    await api("POST", "/taller/cubiertas/sacar", "mecanico", { cubierta: visto(await porCodigo(libre.codigo)), fecha: FECHA });
    expect((await api("PUT", `/trucks/${ids.t2}/disposicion`, "admin", { disposicion_taller: null })).status).toBe(200);
  });
});

describe("borrar un camión con cubiertas", () => {
  it("se frena y dice por qué", async () => {
    const r = await api("DELETE", `/trucks/${ids.t1}`, "admin");
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/cubierta/);
  });
});

describe("el código de cubierta tiene una sola forma", () => {
  it("compra con «TSM 01»; poner una nueva «tsm-1» es 409 «ya existe» y no crea nada", async () => {
    const compra = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-07", codigos: ["tsm01", "TSM-02"] });
    expect(compra.status).toBe(201);
    const guardada = await todas();
    expect(guardada.map((c) => c.codigo)).toEqual(expect.arrayContaining(["TSM 01", "TSM 02"]));
    expect(guardada.find((c) => c.codigo === "TSM 01")).toMatchObject({ codigo_clave: "1" });

    const antes = guardada.length;
    const poner = await api("POST", "/taller/cubiertas/poner", "mecanico", {
      truck_id: ids.t2, posicion: 6, fecha: FECHA, km: 80_000, nueva: { modelo_id: 1, codigo: "tsm-1" },
    });
    expect(poner.status).toBe(409);
    expect(poner.body.error).toBe("Ya hay una cubierta con el código TSM 01.");
    expect((await todas()).length).toBe(antes);
  });

  it("otra compra con «TSM1» o «TSM 002» también es 409, y el mensaje nombra la que ya está, en su forma prolija", async () => {
    const r = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-07", codigos: ["TSM03", "TSM1"] });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("TSM 01");
    expect(await porCodigo("TSM 03")).toBeUndefined();
    expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 1, fecha: "2026-12-07", codigos: ["TSM 002"] })).status).toBe(409);
  });

  it("corregir los datos de una cubierta a un código que ya tiene otra es 409; dejarle el suyo escrito distinto, no", async () => {
    const dos = await porCodigo("TSM 02");
    const choque = await api("PATCH", `/taller/cubiertas/${dos.id}`, "mecanico", { version: dos.version, codigo: "tsm1" });
    expect(choque.status).toBe(409);
    expect(choque.body.error).toBe("Ya hay una cubierta con el código TSM 01.");
    const mismo = await api("PATCH", `/taller/cubiertas/${dos.id}`, "mecanico", { version: dos.version, codigo: "tsm002" });
    expect(mismo.status).toBe(200);
    expect(await porCodigo("TSM 002")).toMatchObject({ id: dos.id, codigo_clave: "2" });
  });

  it("buscar por código compara por clave: «tsm1», «1» y «TSM-001» encuentran TSM 01; «tsm9999» no encuentra nada", async () => {
    const codigosDe = async (q: string) => (await todas(`?q=${encodeURIComponent(q)}`)).map((c) => c.codigo);
    for (const q of ["tsm1", "1", "TSM-001", "tsm 01"]) expect(await codigosDe(q), q).toContain("TSM 01");
    expect(await codigosDe("tsm2")).toContain("TSM 002");
    expect(await codigosDe("tsm9999")).toEqual([]);
    // «tsm» a secas trae todas las de TSM
    expect((await codigosDe("tsm")).length).toBe((await todas()).filter((c) => /^TSM /.test(c.codigo ?? "")).length);
  });

});

describe("el precio de compra (US$) y el costo por km", () => {
  it("la compra guarda el precio en CADA cubierta; sin precio queda null; uno inválido es 400 y no carga nada", async () => {
    const r = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 2, fecha: "2026-12-08", precio_usd: 300, codigos: ["28", "29", "30"] });
    expect(r.status).toBe(201);
    const c28 = await porCodigo("TSM 28");
    expect(c28).toMatchObject({ precio_usd: 300, codigo: "TSM 28", codigo_clave: "28" });
    expect((await porCodigo("30")).precio_usd).toBe(300);
    await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 2, fecha: "2026-12-08", codigos: ["31"] });
    expect((await porCodigo("31")).precio_usd).toBeNull();
    const antes = (await todas()).length;
    for (const malo of [-5, "abc"]) {
      const m = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 2, fecha: "2026-12-08", precio_usd: malo, codigos: ["32"] });
      expect(m.status, String(malo)).toBe(400);
    }
    expect((await todas()).length).toBe(antes);
  });

  it("poner una nueva a mano acepta el precio (también con coma); la corrección de datos lo cambia o lo borra", async () => {
    const poner = await api("POST", "/taller/cubiertas/poner", "mecanico", {
      truck_id: ids.t2, posicion: 6, fecha: FECHA, km: 80_000, nueva: { modelo_id: 1, codigo: "tsm 40", precio_usd: "250,50" },
    });
    expect(poner.status, JSON.stringify(poner.body)).toBe(200);
    const c = await porCodigo("TSM 40");
    expect(c).toMatchObject({ precio_usd: 250.5, estado: "en_uso" });
    const corregida = await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, precio_usd: 280 });
    expect(corregida.status).toBe(200);
    const otra = await porCodigo("TSM 40");
    expect(otra.precio_usd).toBe(280);
    expect((await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: otra.version, precio_usd: "x" })).status).toBe(400);
    // Un PATCH que no menciona el precio no lo toca; uno con null lo borra.
    await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: otra.version, obs: "revisada" });
    const sinTocar = await porCodigo("TSM 40");
    expect(sinTocar.precio_usd).toBe(280);
    await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: sinTocar.version, precio_usd: null });
    expect((await porCodigo("TSM 40")).precio_usd).toBeNull();
  });
});

describe("el precio de referencia del modelo", () => {
  const modelo = async (id: number) => ((await api("GET", "/taller/modelos", "mecanico")).body.data as any[]).find((m) => m.id === id);

  it("arranca sin precio; se carga al crear el modelo y se corrige o se borra con PATCH (inválido es 400)", async () => {
    expect((await modelo(3)).precio_usd).toBeNull();
    const nuevo = await api("POST", "/taller/modelos", "mecanico", { nombre: "Onix HO788", medida: "295/80 R22.5", precio_usd: 300 });
    expect(nuevo.status).toBe(201);
    expect(nuevo.body.data.precio_usd).toBe(300);
    const id = nuevo.body.data.id;
    expect((await api("PATCH", `/taller/modelos/${id}`, "mecanico", { precio_usd: "320,5" })).body.data.precio_usd).toBe(320.5);
    expect((await api("PATCH", `/taller/modelos/${id}`, "mecanico", { medida: "315/80 R22.5" })).body.data.precio_usd).toBe(320.5);
    expect((await api("PATCH", `/taller/modelos/${id}`, "mecanico", { precio_usd: "x" })).status).toBe(400);
    expect((await api("PATCH", `/taller/modelos/${id}`, "mecanico", { precio_usd: null })).body.data.precio_usd).toBeNull();
    expect((await api("POST", "/taller/modelos", "mecanico", { nombre: "Malo", precio_usd: -1 })).status).toBe(400);
  });

  it("una compra con precio lo deja como último precio del modelo; sin precio no lo toca; el de cada cubierta no cambia después", async () => {
    await api("PATCH", "/taller/modelos/4", "mecanico", { precio_usd: 500 });
    const sin = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 4, fecha: "2026-12-09", codigos: ["50"] });
    expect(sin.status).toBe(201);
    expect((await modelo(4)).precio_usd).toBe(500);
    expect((await porCodigo("50")).precio_usd).toBeNull();

    const a = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 4, fecha: "2026-12-09", precio_usd: 576, codigos: ["51", "52"] });
    expect(a.status).toBe(201);
    expect((await modelo(4)).precio_usd).toBe(576);
    // Sube el precio de referencia otra vez: las ya compradas conservan el suyo (y con él su costo por km).
    await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 4, fecha: "2026-12-10", precio_usd: 600, codigos: ["53"] });
    expect((await modelo(4)).precio_usd).toBe(600);
    expect((await porCodigo("51")).precio_usd).toBe(576);
    expect((await porCodigo("53")).precio_usd).toBe(600);
    await api("PATCH", "/taller/modelos/4", "mecanico", { precio_usd: 999 });
    expect((await porCodigo("51")).precio_usd).toBe(576);
  });

  it("una compra rechazada (código repetido) no cambia el precio del modelo", async () => {
    const antes = (await modelo(4)).precio_usd;
    const r = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: 4, fecha: "2026-12-10", precio_usd: 111, codigos: ["51"] });
    expect(r.status).toBe(409);
    expect((await modelo(4)).precio_usd).toBe(antes);
  });
});

