import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";
import { formaDelCodigo } from "../shared/taller/codigo-cubierta";

/**
 * El service que mueve cubiertas desde el dibujo, contra una D1 de verdad con TODAS las migraciones: que todo (el service, sus
 * ítems y los movimientos) entre en UN solo batch y que un 409 a mitad de camino no deje NADA es lo que se prueba, y con un fake
 * pasaría igual aunque estuviera mal escrito.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, otro: 0, mecanico: 0 };
const FECHA = "2026-12-04";

async function insertarCamion(plate: string, km: number) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION CHICO', 0, ?, 0, 'disponible', 'camion')")
    .bind(plate, km)
    .run();
  return r.meta.last_row_id as number;
}

async function api(method: string, url: string, json?: unknown) {
  const token = await signToken({ id: ids.mecanico, name: "mecanico", role: "mecanico", driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const todas = async () => (await api("GET", "/taller/cubiertas")).body.data as any[];
const porCodigo = async (codigo: string) => (await todas()).find((c) => c.codigo === formaDelCodigo(codigo).mostrar);
const visto = (c: any) => ({ id: c.id, version: c.version });
const nuevaEnPosicion = (posicion: number, codigo: string) => api("POST", "/taller/cubiertas/poner", { truck_id: ids.camion, posicion, fecha: "2026-11-01", km: 100_000, nueva: { modelo_id: 1, codigo } });
const ocupante = async (posicion: number) => (await todas()).find((c) => c.estado === "en_uso" && c.truck_id === ids.camion && c.posicion === posicion);
const cuantos = async (tabla: string) => (await base.db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).first<{ n: number }>())!.n;

beforeAll(async () => {
  base = await baseReal();
  ids.camion = await insertarCamion("SVC 0001", 100_000);
  ids.otro = await insertarCamion("SVC 0002", 50_000);
  const u = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('m@svc.test', 'x', 'mecanico', 'mecanico')").run();
  ids.mecanico = u.meta.last_row_id as number;
  // Un camión chico: 2 delanteras (1 y 2) y 4 traseras (3 a 6). Seis cubiertas puestas, y tres más en el stock.
  for (let p = 1; p <= 6; p++) expect((await nuevaEnPosicion(p, `S${p}`)).status).toBe(200);
  const compra = await api("POST", "/taller/cubiertas/compras", { modelo_id: 1, fecha: "2026-11-02", codigos: ["ST1", "ST2", "ST3"] });
  expect(compra.status).toBe(201);
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

const revisada = async (p: number) => ({ posicion: p, actual: visto(await ocupante(p)), accion: "revisada" });

describe("el service que rota, cambia, agrega y balancea desde el dibujo", () => {
  it("rota la 3 con la 4, cambia la 1 por una del stock, agrega una nueva en la 6 vacía y balancea la 2: todo en un solo service", async () => {
    // La 6 se deja vacía a mano para poder agregar una nueva desde el service.
    const sacada = await ocupante(6);
    expect((await api("POST", "/taller/cubiertas/sacar", { cubierta: visto(sacada), fecha: "2026-12-01", km: 100_000 })).status).toBe(200);

    const c1 = await ocupante(1);
    const c3 = await ocupante(3);
    const c4 = await ocupante(4);
    const stock = await porCodigo("ST1");
    const antes = { services: await cuantos("taller_services"), items: await cuantos("taller_service_items") };

    const r = await api("POST", "/taller/services", {
      truck_id: ids.camion,
      fecha: FECHA,
      km: 100_500,
      tipos: ["A", "R"],
      mecanico_texto: "Raúl",
      cubiertas: [
        { posicion: 1, actual: visto(c1), accion: "cambiar", cubierta: visto(stock) },
        { posicion: 2, actual: visto(await ocupante(2)), accion: "revisada", balancear: true },
        { posicion: 3, actual: visto(c3), accion: "rotar", con: 4 },
        { posicion: 4, actual: visto(c4), accion: "rotar", con: 3 },
        await revisada(5),
        { posicion: 6, actual: null, accion: "agregar", nueva: { modelo_id: 2, codigo: "NUEVA6" } },
      ],
    });
    expect(r.status).toBe(201);
    const id = r.body.data.id as number;

    // El service y un ítem por posición tocada (más el balanceo).
    expect(await cuantos("taller_services")).toBe(antes.services + 1);
    const items = (await base.db.prepare("SELECT sujeto, pieza, obs FROM taller_service_items WHERE service_id = ? AND seccion = 'Cubiertas'").bind(id).all()).results as any[];
    expect(items).toHaveLength(7);
    expect(items.some((i) => /rotada con la 4/.test(i.obs))).toBe(true);
    expect(items.some((i) => /Balanceo de la cubierta 2/.test(i.pieza))).toBe(true);
    expect(await cuantos("taller_service_items")).toBe(antes.items + 7);

    // Cada movimiento quedó en la base, ligado al service y con la fecha y el km del service.
    expect((await ocupante(1)).codigo).toBe(formaDelCodigo("ST1").mostrar);
    expect((await ocupante(3)).id).toBe(c4.id);
    expect((await ocupante(4)).id).toBe(c3.id);
    expect((await ocupante(6)).codigo).toBe(formaDelCodigo("NUEVA6").mostrar);
    const saliente = (await todas()).find((c) => c.id === c1.id);
    expect(saliente.estado).toBe("stock_usada");
    const ligados = (await base.db.prepare("SELECT COUNT(*) AS n FROM cubierta_tramos WHERE service_abre_id = ?1 OR service_cierra_id = ?1").bind(id).first<{ n: number }>())!.n;
    expect(ligados).toBeGreaterThanOrEqual(8);
    const balanceo = await base.db.prepare("SELECT cubierta_id, fecha, km FROM cubierta_balanceos WHERE service_id = ?").bind(id).all();
    expect(balanceo.results).toEqual([{ cubierta_id: (await ocupante(2)).id, fecha: FECHA, km: 100_500 }]);

    // El recorrido de la cubierta que salió dice de qué service fue.
    const recorrido = (await api("GET", `/taller/cubiertas/${c1.id}`)).body.data;
    expect(JSON.stringify(recorrido.tramos)).toContain("A+R del 04/12");
  });

  it("la 5 (rueda doble) no admite balanceo: 400 y no se guarda nada", async () => {
    const antes = await cuantos("taller_services");
    const r = await api("POST", "/taller/services", { truck_id: ids.camion, fecha: FECHA, km: 100_600, tipos: ["A"], cubiertas: [{ ...(await revisada(5)), balancear: true }] });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/delanteras/);
    expect(await cuantos("taller_services")).toBe(antes);
  });

  it("si otra persona movió una cubierta desde que se abrió el formulario: 409 y no queda NADA (ni el service ni los otros movimientos)", async () => {
    const c2 = await ocupante(2);
    const c5 = await ocupante(5);
    const c3 = await ocupante(3);
    const c4 = await ocupante(4);
    const vistaVieja = visto(c5);
    // Otra persona rota la 5 con otra y la versión cambia.
    expect((await api("POST", "/taller/cubiertas/rotar", { truck_id: ids.camion, a: visto(c3), b: visto(c4), fecha: "2026-12-04", km: 100_500 })).status).toBe(200);
    const nuevoC3 = await ocupante(3);
    const nuevoC4 = await ocupante(4);
    const antes = { services: await cuantos("taller_services"), items: await cuantos("taller_service_items"), tramos: await cuantos("cubierta_tramos"), bal: await cuantos("cubierta_balanceos") };

    const r = await api("POST", "/taller/services", {
      truck_id: ids.camion,
      fecha: FECHA,
      km: 100_700,
      tipos: ["A"],
      cubiertas: [
        { posicion: 2, actual: visto(c2), accion: "revisada", balancear: true },
        // Esta es la que quedó vieja: la 3 y la 4 se movieron después de que se abrió el formulario.
        { posicion: 3, actual: visto(c3), accion: "revisada" },
        { posicion: 5, actual: vistaVieja, accion: "revisada" },
      ],
    });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/Otra persona movió una cubierta; recargá/);
    expect(await cuantos("taller_services")).toBe(antes.services);
    expect(await cuantos("taller_service_items")).toBe(antes.items);
    expect(await cuantos("cubierta_tramos")).toBe(antes.tramos);
    expect(await cuantos("cubierta_balanceos")).toBe(antes.bal);
    expect((await ocupante(3)).id).toBe(nuevoC3.id);
    expect((await ocupante(4)).id).toBe(nuevoC4.id);
  });

  it("un código repetido de una cubierta nueva es 409 y no deja nada", async () => {
    const antes = await cuantos("taller_services");
    const c6 = await ocupante(6);
    const r = await api("POST", "/taller/services", {
      truck_id: ids.camion,
      fecha: FECHA,
      km: 100_800,
      tipos: ["A"],
      cubiertas: [{ posicion: 6, actual: visto(c6), accion: "agregar", nueva: { modelo_id: 1, codigo: "S1" } }],
    });
    expect(r.status).toBe(409);
    expect(await cuantos("taller_services")).toBe(antes);
  });
});

describe("un service sin cubiertas sigue igual, y uno que las movió no se borra", () => {
  it("un service común se crea, se edita y se borra como siempre", async () => {
    const r = await api("POST", "/taller/services", { truck_id: ids.otro, fecha: FECHA, km: 50_100, tipos: ["A"] });
    expect(r.status).toBe(201);
    const id = r.body.data.id;
    const s = (await api("GET", `/taller/services/${id}`)).body.data;
    expect((await api("PATCH", `/taller/services/${id}`, { version: s.version, truck_id: ids.otro, fecha: FECHA, km: 50_100, tipos: ["A", "R"] })).status).toBe(200);
    const editado = (await api("GET", `/taller/services/${id}`)).body.data;
    expect((await api("DELETE", `/taller/services/${id}?version=${editado.version}`)).status).toBe(200);
  });

  it("al service que movió cubiertas no se lo puede borrar, y al editarlo se conservan sus ítems de cubiertas", async () => {
    const r = await api("POST", "/taller/services", {
      truck_id: ids.camion,
      fecha: "2026-12-05",
      km: 100_900,
      tipos: ["A"],
      cubiertas: [{ posicion: 2, actual: visto(await ocupante(2)), accion: "revisada", balancear: true }],
    });
    expect(r.status).toBe(201);
    const id = r.body.data.id;
    const s = (await api("GET", `/taller/services/${id}`)).body.data;
    const borrar = await api("DELETE", `/taller/services/${id}?version=${s.version}`);
    expect(borrar.status).toBe(409);
    expect(borrar.body.error).toBe("Este service movió cubiertas; para corregirlo, mové las cubiertas desde el dibujo.");
    const editar = await api("PATCH", `/taller/services/${id}`, { version: s.version, truck_id: ids.camion, fecha: "2026-12-05", km: 100_900, tipos: ["A", "R"], obs: "con nota" });
    expect(editar.status).toBe(200);
    const items = (await base.db.prepare("SELECT COUNT(*) AS n FROM taller_service_items WHERE service_id = ? AND seccion = 'Cubiertas'").bind(id).first<{ n: number }>())!.n;
    expect(items).toBe(2);
  });
});
