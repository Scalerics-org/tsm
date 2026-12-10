import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { baseReal } from "./helpers/d1-real";

/**
 * Baterías contra una D1 de verdad, por la API como la usa Raúl: modelo, stock, poner, sacar, baja, historia, cuántas lleva cada
 * vehículo, permisos y el precio que el encargado no ve.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, remolque: 0, mecanico: 0, encargado: 0, lector: 0, admin: 0, miguel: 0, chofer: 0, modelo: 0 };
type Rol = "mecanico" | "encargado" | "lector" | "admin";

async function camion(plate: string, clase: string) {
  const r = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, 1000, 0, 'disponible', ?)")
    .bind(plate, clase)
    .run();
  return r.meta.last_row_id as number;
}
async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

beforeAll(async () => {
  base = await baseReal();
  ids.camion = await camion("BAT 0001", "camion");
  ids.remolque = await camion("BAT 0101", "remolque");
  ids.mecanico = await usuario("m@bat.test", "mecanico");
  ids.encargado = await usuario("e@bat.test", "encargado");
  ids.lector = await usuario("l@bat.test", "lector");
  ids.admin = await usuario("a@bat.test", "admin");
  ids.miguel = (await base.db.prepare("INSERT INTO mecanicos (nombre) VALUES ('Miguel')").run()).meta.last_row_id as number;
  ids.chofer = (await base.db.prepare("INSERT INTO drivers (name, document) VALUES ('Carlos', 'BAT-CI-1')").run()).meta.last_row_id as number;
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

const todo = async (rol: Rol = "mecanico") => (await api("GET", "/taller/baterias", rol)).body.data;
const bateria = async (codigo: string) => (await todo()).baterias.find((b: any) => b.codigo === codigo);
const hoy = () => new Date().toISOString().slice(0, 10);

describe("baterías por la API", () => {
  it("un modelo nuevo: la garantía por defecto es de 18 meses; el mismo modelo dos veces es 409", async () => {
    const r = await api("POST", "/taller/baterias/modelos", "mecanico", { marca: "Moura", modelo: "M180", amperes: 180 });
    expect(r.status).toBe(201);
    ids.modelo = r.body.data.id;
    const m = (await todo()).modelos.find((x: any) => x.id === ids.modelo);
    expect(m).toMatchObject({ marca: "Moura", amperes: 180, garantia_meses: 18, activo: 1 });
    expect((await api("POST", "/taller/baterias/modelos", "encargado", { marca: "moura", modelo: "m180", amperes: 180 })).status).toBe(409);
    expect((await api("POST", "/taller/baterias/modelos", "admin", { marca: "", amperes: 180 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/modelos", "admin", { marca: "X", amperes: 0 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/modelos", "admin", { marca: "X", amperes: 100, garantia_meses: 0 })).status).toBe(400);
  });

  it("dos al stock con código y precio; el código repetido (aunque cambie el formato) es 409", async () => {
    const a = await api("POST", "/taller/baterias", "mecanico", { modelo_id: ids.modelo, codigo: "BT-1", fecha_compra: "2025-06-10", proveedor: "Vendedor Montevideo", precio_usd: 210 });
    expect(a.status).toBe(201);
    expect((await api("POST", "/taller/baterias", "mecanico", { modelo_id: ids.modelo, codigo: "bt 1" })).status).toBe(409);
    expect((await api("POST", "/taller/baterias", "mecanico", { modelo_id: ids.modelo, codigo: "BT-2", fecha_compra: "2025-06-10" })).status).toBe(201);
    expect(await bateria("BT-1")).toMatchObject({ estado: "stock", fecha_compra: "2025-06-10", proveedor: "Vendedor Montevideo", precio_usd: 210, version: 1 });
  });

  it("varias sin código de una vez; con código y más de una, 400; modelo que no existe, 404; fecha del futuro, 400", async () => {
    expect((await api("POST", "/taller/baterias", "mecanico", { modelo_id: ids.modelo, cantidad: 3 })).body.data.cargadas).toBe(3);
    expect((await api("POST", "/taller/baterias", "mecanico", { modelo_id: ids.modelo, cantidad: 2, codigo: "ZZ" })).status).toBe(400);
    expect((await api("POST", "/taller/baterias", "mecanico", { modelo_id: 9999 })).status).toBe(404);
    expect((await api("POST", "/taller/baterias", "mecanico", { modelo_id: ids.modelo, fecha_compra: "2999-01-01" })).status).toBe(400);
  });

  it("un camión lleva 2 por defecto y un remolque 0: poner en un remolque sin baterías es 400 hasta que se cambie cuántas lleva", async () => {
    const b = await bateria("BT-1");
    const dato = { bateria_id: b.id, truck_id: ids.remolque, posicion: 1, fecha: "2026-06-01", version: b.version };
    const r = await api("POST", "/taller/baterias/poner", "mecanico", dato);
    expect(r.status).toBe(400);
    expect((await api("POST", "/taller/baterias/cantidad", "mecanico", { truck_id: ids.remolque, cantidad: 1 })).body.data.cantidad).toBe(1);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", dato)).status).toBe(201);
    // Bajar la cantidad con una batería puesta más arriba no se puede.
    expect((await api("POST", "/taller/baterias/cantidad", "mecanico", { truck_id: ids.remolque, cantidad: 0 })).status).toBe(409);
    expect((await api("POST", "/taller/baterias/cantidad", "mecanico", { truck_id: ids.remolque, cantidad: 7 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/cantidad", "mecanico", { truck_id: 9999, cantidad: 1 })).status).toBe(404);
  });

  it("poner con quién, dónde y chofer; la historia queda; la posición ocupada y la versión vieja dan 409", async () => {
    const b2 = await bateria("BT-2");
    const dato = { bateria_id: b2.id, truck_id: ids.camion, posicion: 1, fecha: "2026-06-01", donde: "vendedor Montevideo", mecanico_texto: "Vendedor", driver_id: ids.chofer, version: b2.version };
    expect((await api("POST", "/taller/baterias/poner", "encargado", dato)).status).toBe(201);
    const t = await todo();
    expect(t.puestas.find((p: any) => p.bateria_id === b2.id && p.hasta == null)).toMatchObject({
      truck_id: ids.camion,
      posicion: 1,
      desde: "2026-06-01",
      donde: "vendedor Montevideo",
      mecanico_texto: "Vendedor",
      mecanico_id: null,
      driver_id: ids.chofer,
    });
    expect(await bateria("BT-2")).toMatchObject({ estado: "puesta", version: 2 });
    // La misma batería otra vez (ya no está en stock; con la versión vieja es un 409 de todos modos).
    expect((await api("POST", "/taller/baterias/poner", "mecanico", dato)).status).toBe(409);
    // Otra batería en la misma posición.
    const otra = t.baterias.find((b: any) => b.estado === "stock" && b.codigo == null);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { bateria_id: otra.id, truck_id: ids.camion, posicion: 1, fecha: "2026-06-02", version: otra.version })).status).toBe(409);
    // Posición fuera de lo que lleva el camión (2).
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { bateria_id: otra.id, truck_id: ids.camion, posicion: 3, fecha: "2026-06-02", version: otra.version })).status).toBe(400);
    // Mecánico de la lista.
    const ok2 = await api("POST", "/taller/baterias/poner", "mecanico", { bateria_id: otra.id, truck_id: ids.camion, posicion: 2, fecha: "2026-06-02", mecanico_id: ids.miguel, version: otra.version });
    expect(ok2.status).toBe(201);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { bateria_id: otra.id, truck_id: ids.camion, posicion: 2, fecha: "2026-06-02", mecanico_id: 9999, version: otra.version + 1 })).status).toBe(409);
  });

  it("un chofer o un mecánico que no existen, 400; un día inválido o futuro, 400", async () => {
    const t = await todo();
    const libre = t.baterias.find((b: any) => b.estado === "stock");
    const base_ = { bateria_id: libre.id, truck_id: ids.camion, posicion: 2, version: libre.version };
    // La posición 2 del camión ya está ocupada: se prueba con el remolque (1 posición libre tras sacar) no; basta ver el 400 de datos.
    const c = await api("POST", "/taller/baterias/cantidad", "mecanico", { truck_id: ids.camion, cantidad: 3 });
    expect(c.status).toBe(200);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { ...base_, posicion: 3, fecha: "2026-06-03", driver_id: 99999 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { ...base_, posicion: 3, fecha: "2026-06-03", mecanico_id: 99999 })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { ...base_, posicion: 3, fecha: "mañana" })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { ...base_, posicion: 3, fecha: "2999-01-01" })).status).toBe(400);
  });

  it("sacar a stock cierra el período, no pide motivo, y la batería se puede volver a poner (la historia suma otro período)", async () => {
    const b2 = await bateria("BT-2");
    const r = await api("POST", "/taller/baterias/sacar", "mecanico", { bateria_id: b2.id, destino: "stock", fecha: "2026-07-01", version: b2.version });
    expect(r.status).toBe(200);
    const t = await todo();
    expect(t.puestas.find((p: any) => p.bateria_id === b2.id)).toMatchObject({ hasta: "2026-07-01", destino_salida: "stock" });
    expect(t.baterias.find((b: any) => b.id === b2.id)).toMatchObject({ estado: "stock", version: b2.version + 1 });
    const de = t.baterias.find((b: any) => b.id === b2.id);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { bateria_id: b2.id, truck_id: ids.camion, posicion: 1, fecha: "2026-07-02", version: de.version })).status).toBe(201);
    expect((await todo()).puestas.filter((p: any) => p.bateria_id === b2.id)).toHaveLength(2);
  });

  it("no se saca antes de que se puso, y sacar con una versión vieja es 409", async () => {
    const b2 = await bateria("BT-2");
    expect((await api("POST", "/taller/baterias/sacar", "mecanico", { bateria_id: b2.id, destino: "stock", fecha: "2026-07-01", version: b2.version })).status).toBe(400);
    expect((await api("POST", "/taller/baterias/sacar", "mecanico", { bateria_id: b2.id, destino: "stock", fecha: "2026-08-01", version: b2.version - 1 })).status).toBe(409);
  });

  it("la baja pide el motivo (se rompió en garantía) y queda en la historia; una de baja no vuelve", async () => {
    const b2 = await bateria("BT-2");
    const sinMotivo = await api("POST", "/taller/baterias/baja", "mecanico", { bateria_id: b2.id, fecha: "2026-12-05", version: b2.version });
    expect(sinMotivo.status).toBe(400);
    const r = await api("POST", "/taller/baterias/baja", "mecanico", { bateria_id: b2.id, fecha: "2026-12-05", motivo: "se rompió en garantía", version: b2.version });
    expect(r.status).toBe(200);
    const t = await todo();
    expect(t.puestas.filter((p: any) => p.bateria_id === b2.id).at(-1)).toMatchObject({ hasta: "2026-12-05", destino_salida: "baja", motivo: "se rompió en garantía" });
    expect(t.baterias.find((b: any) => b.id === b2.id).estado).toBe("baja");
    const de = t.baterias.find((b: any) => b.id === b2.id);
    expect((await api("POST", "/taller/baterias/poner", "mecanico", { bateria_id: b2.id, truck_id: ids.camion, posicion: 1, fecha: "2026-12-06", version: de.version })).status).toBe(409);
    expect((await api("POST", "/taller/baterias/baja", "mecanico", { bateria_id: b2.id, fecha: "2026-12-06", motivo: "otra vez", version: de.version })).status).toBe(409);
  });

  it("una batería de stock se da de baja directo (el motivo queda en su observación)", async () => {
    const libre = (await todo()).baterias.find((b: any) => b.estado === "stock");
    expect((await api("POST", "/taller/baterias/baja", "mecanico", { bateria_id: libre.id, fecha: hoy(), motivo: "vencida en el depósito", version: libre.version })).status).toBe(200);
    expect((await todo()).baterias.find((b: any) => b.id === libre.id)).toMatchObject({ estado: "baja", obs: "vencida en el depósito" });
  });
});

describe("permisos y precio", () => {
  it("el encargado escribe, pero no recibe el precio ni lo carga (se le ignora el que mande)", async () => {
    const lista = await api("GET", "/taller/baterias", "encargado");
    expect(lista.status).toBe(200);
    expect(lista.texto).not.toContain("precio");
    const r = await api("POST", "/taller/baterias", "encargado", { modelo_id: ids.modelo, codigo: "ENC-1", precio_usd: 999 });
    expect(r.status).toBe(201);
    const fila = await base.db.prepare("SELECT precio_usd AS p FROM baterias WHERE codigo = 'ENC-1'").first<{ p: number | null }>();
    expect(fila!.p).toBeNull();
  });

  it("admin, mecánico y lector ven el precio", async () => {
    for (const rol of ["admin", "mecanico", "lector"] as const) {
      const b = (await todo(rol)).baterias.find((x: any) => x.codigo === "BT-1");
      expect(b.precio_usd, rol).toBe(210);
    }
  });

  it("el lector mira (200) y no escribe nada (403); el precio del admin sí se guarda", async () => {
    expect((await api("GET", "/taller/baterias", "lector")).status).toBe(200);
    for (const [m, u] of [["POST", "/taller/baterias/modelos"], ["POST", "/taller/baterias"], ["POST", "/taller/baterias/poner"], ["POST", "/taller/baterias/sacar"], ["POST", "/taller/baterias/baja"], ["POST", "/taller/baterias/cantidad"]]) {
      expect((await api(m, u, "lector", { modelo_id: ids.modelo })).status, u).toBe(403);
    }
    expect((await api("POST", "/taller/baterias", "admin", { modelo_id: ids.modelo, codigo: "ADM-1", precio_usd: 150 })).status).toBe(201);
    expect((await bateria("ADM-1")).precio_usd).toBe(150);
  });
});
