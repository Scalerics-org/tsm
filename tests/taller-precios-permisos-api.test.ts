import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { puedeEditarPrecios, puedeVerPrecios, segunQuienMira, sinPrecio } from "../shared/taller/precios";
import { formaDelCodigo } from "../shared/taller/codigo-cubierta";
import { baseReal } from "./helpers/d1-real";

/**
 * El precio de las cubiertas (y el costo por km, que se calcula de él) lo ven Raúl (mecánico), Rodrigo (admin) y Aníbal (lector);
 * el encargado NO: ni en el JSON ni se le toma el que mande. Contra una D1 de verdad, ruta por ruta: «sin pantalla» no alcanza,
 * porque el que mira la pestaña de red vería el precio igual.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";
const FECHA = "2026-12-04";

async function usuario(email: string, role: string) {
  const r = await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run();
  return r.meta.last_row_id as number;
}

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  const texto = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(texto);
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status, body, texto };
}

const precioEnBase = async (codigo: string) => (await base.db.prepare("SELECT precio_usd AS p FROM cubiertas WHERE codigo = ?").bind(formaDelCodigo(codigo).mostrar).first<{ p: number | null }>())?.p ?? null;
const precioDelModelo = async (id: number) => (await base.db.prepare("SELECT precio_usd AS p FROM cubierta_modelos WHERE id = ?").bind(id).first<{ p: number | null }>())?.p ?? null;
const porCodigo = async (codigo: string, rol: Rol = "mecanico") => ((await api("GET", "/taller/cubiertas", rol)).body.data as any[]).find((c) => c.codigo === formaDelCodigo(codigo).mostrar);

let modeloConPrecio = 0;

beforeAll(async () => {
  base = await baseReal();
  const t = await base.db
    .prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('PRE 0001', '', '', 0, 'CAMION CHICO', 0, 10000, 0, 'disponible', 'camion')")
    .run();
  ids.camion = t.meta.last_row_id as number;
  ids.admin = await usuario("a@pre.test", "admin");
  ids.encargado = await usuario("e@pre.test", "encargado");
  ids.mecanico = await usuario("m@pre.test", "mecanico");
  ids.lector = await usuario("l@pre.test", "lector");

  // Lo carga Raúl con precio: un modelo, una compra para el stock y una cubierta puesta que ya hizo km.
  const m = await api("POST", "/taller/modelos", "mecanico", { nombre: "Modelo caro", medida: "295/80", precio_usd: 450 });
  expect(m.status).toBe(201);
  modeloConPrecio = m.body.data.id;
  expect((await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: modeloConPrecio, fecha: "2026-11-02", codigos: ["PST1"], precio_usd: 300 })).status).toBe(201);
  expect((await api("POST", "/taller/cubiertas/poner", "mecanico", { truck_id: ids.camion, posicion: 1, fecha: "2026-11-01", km: 5000, nueva: { modelo_id: modeloConPrecio, codigo: "PUSO1", precio_usd: 350 } })).status).toBe(200);
  await base.db.prepare("UPDATE trucks SET odometer_km = 9000 WHERE id = ?").bind(ids.camion).run();
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("quién ve y quién escribe el precio", () => {
  it("lo ven admin, mecánico y lector; lo escriben admin y mecánico; el encargado ni lo ve ni lo escribe", () => {
    expect(puedeVerPrecios("admin")).toBe(true);
    expect(puedeVerPrecios("mecanico")).toBe(true);
    expect(puedeVerPrecios("lector")).toBe(true);
    expect(puedeVerPrecios("encargado")).toBe(false);
    expect(puedeVerPrecios("chofer")).toBe(false);
    expect(puedeVerPrecios(undefined)).toBe(false);
    expect(puedeEditarPrecios("admin")).toBe(true);
    expect(puedeEditarPrecios("mecanico")).toBe(true);
    expect(puedeEditarPrecios("lector")).toBe(false);
    expect(puedeEditarPrecios("encargado")).toBe(false);
  });

  it("sinPrecio y segunQuienMira sacan la clave (no la dejan en null)", () => {
    expect("precio_usd" in sinPrecio({ id: 1, precio_usd: 5 })).toBe(false);
    expect(segunQuienMira("encargado", [{ id: 1, precio_usd: 5 }])).toEqual([{ id: 1 }]);
    expect(segunQuienMira("mecanico", [{ id: 1, precio_usd: 5 }])).toEqual([{ id: 1, precio_usd: 5 }]);
  });
});

describe("lo que el encargado recibe: ninguna ruta de cubiertas trae el precio", () => {
  it("el listado de cubiertas (todas, en uso, stock y por camión) no trae precio_usd en ningún lado del JSON", async () => {
    for (const url of ["/taller/cubiertas", "/taller/cubiertas?grupo=stock", "/taller/cubiertas?grupo=en_uso", `/taller/cubiertas?truck_id=${ids.camion}`, "/taller/cubiertas?q=PUSO1"]) {
      const r = await api("GET", url, "encargado");
      expect(r.status, url).toBe(200);
      expect(r.texto, url).not.toContain("precio");
      expect(r.body.data.length, url).toBeGreaterThan(0);
    }
  });

  it("una cubierta (con su recorrido) no trae precio, pero sí los km", async () => {
    const puesta = await porCodigo("PUSO1");
    const r = await api("GET", `/taller/cubiertas/${puesta.id}`, "encargado");
    expect(r.status).toBe(200);
    expect(r.texto).not.toContain("precio");
    expect(r.body.data.km_recorridos).toBe(4000);
    expect(r.body.data.tramos.length).toBeGreaterThan(0);
    expect(r.body.data.codigo).toBe(formaDelCodigo("PUSO1").mostrar);
  });

  it("los modelos no traen precio", async () => {
    const r = await api("GET", "/taller/modelos", "encargado");
    expect(r.status).toBe(200);
    expect(r.texto).not.toContain("precio");
    expect(r.body.data.find((m: any) => m.id === modeloConPrecio).nombre).toBe("Modelo caro");
  });

  it("el stock (compras ya cargadas con precio) tampoco", async () => {
    const r = await api("GET", "/taller/cubiertas?grupo=stock", "encargado");
    expect(r.texto).not.toContain("precio");
    expect(r.body.data.some((c: any) => c.codigo === formaDelCodigo("PST1").mostrar)).toBe(true);
  });
});

describe("lo que el mecánico y el admin sí reciben", () => {
  for (const rol of ["mecanico", "admin"] as const) {
    it(`${rol}: el precio de cada cubierta, de una sola y de los modelos`, async () => {
      expect((await porCodigo("PUSO1", rol)).precio_usd).toBe(350);
      expect((await porCodigo("PST1", rol)).precio_usd).toBe(300);
      const una = await api("GET", `/taller/cubiertas/${(await porCodigo("PUSO1", rol)).id}`, rol);
      expect(una.body.data.precio_usd).toBe(350);
      const modelos = await api("GET", "/taller/modelos", rol);
      // La compra con precio actualizó el último precio de referencia del modelo.
      expect(modelos.body.data.find((m: any) => m.id === modeloConPrecio).precio_usd).toBe(300);
    });
  }
});

describe("el lector ve el precio pero no escribe", () => {
  it("recibe precio_usd en el listado, en una cubierta y en los modelos", async () => {
    expect((await porCodigo("PUSO1", "lector")).precio_usd).toBe(350);
    const una = await api("GET", `/taller/cubiertas/${(await porCodigo("PUSO1")).id}`, "lector");
    expect(una.status).toBe(200);
    expect(una.body.data.precio_usd).toBe(350);
    const modelos = await api("GET", "/taller/modelos", "lector");
    expect(modelos.status).toBe(200);
    expect(modelos.body.data.find((m: any) => m.id === modeloConPrecio).precio_usd).toBe(300);
  });

  it("no escribe: 403 y el precio de la base no cambia (el recorrido completo de rutas está en taller-lector-solo-mirar-api.test.ts)", async () => {
    const puesta = await porCodigo("PUSO1");
    expect((await api("PATCH", `/taller/cubiertas/${puesta.id}`, "lector", { version: puesta.version, precio_usd: 1 })).status).toBe(403);
    expect((await api("POST", "/taller/modelos", "lector", { nombre: "X", precio_usd: 1 })).status).toBe(403);
    expect(await precioEnBase("PUSO1")).toBe(350);
  });
});

describe("el encargado manda un precio: se ignora y queda el que había", () => {
  it("PATCH de una cubierta con precio: 200 (no 403) y el precio de la base no cambia", async () => {
    const puesta = await porCodigo("PUSO1");
    const r = await api("PATCH", `/taller/cubiertas/${puesta.id}`, "encargado", { version: puesta.version, obs: "revisada", precio_usd: 1 });
    expect(r.status).toBe(200);
    expect(await precioEnBase("PUSO1")).toBe(350);
    expect((await porCodigo("PUSO1")).obs).toBe("revisada");
  });

  it("PATCH de una cubierta sin precio en la base: sigue sin precio", async () => {
    const m = await api("POST", "/taller/cubiertas/compras", "mecanico", { modelo_id: modeloConPrecio, fecha: FECHA, codigos: ["PSIN1"] });
    expect(m.status).toBe(201);
    const c = await porCodigo("PSIN1");
    expect((await api("PATCH", `/taller/cubiertas/${c.id}`, "encargado", { version: c.version, precio_usd: 999 })).status).toBe(200);
    expect(await precioEnBase("PSIN1")).toBeNull();
  });

  it("PATCH de un modelo: cambia el nombre y se queda con el precio de antes", async () => {
    const antes = await precioDelModelo(modeloConPrecio);
    const r = await api("PATCH", `/taller/modelos/${modeloConPrecio}`, "encargado", { nombre: "Modelo renombrado", precio_usd: 1 });
    expect(r.status).toBe(200);
    expect(r.texto).not.toContain("precio");
    expect(await precioDelModelo(modeloConPrecio)).toBe(antes);
  });

  it("crear un modelo con precio: se crea sin precio, y la respuesta tampoco lo trae", async () => {
    const r = await api("POST", "/taller/modelos", "encargado", { nombre: "Modelo del encargado", medida: "11R22.5", precio_usd: 777 });
    expect(r.status).toBe(201);
    expect(r.texto).not.toContain("precio");
    expect(await precioDelModelo(r.body.data.id)).toBeNull();
  });

  it("cargar una compra con precio: las cubiertas quedan sin precio y el del modelo no se toca", async () => {
    const antes = await precioDelModelo(modeloConPrecio);
    const r = await api("POST", "/taller/cubiertas/compras", "encargado", { modelo_id: modeloConPrecio, fecha: FECHA, codigos: ["PENC1", "PENC2"], precio_usd: 123 });
    expect(r.status).toBe(201);
    expect(await precioEnBase("PENC1")).toBeNull();
    expect(await precioEnBase("PENC2")).toBeNull();
    expect(await precioDelModelo(modeloConPrecio)).toBe(antes);
  });

  it("poner una cubierta nueva con precio: queda sin precio", async () => {
    const r = await api("POST", "/taller/cubiertas/poner", "encargado", { truck_id: ids.camion, posicion: 2, fecha: FECHA, km: 9000, nueva: { modelo_id: modeloConPrecio, codigo: "PENC3", precio_usd: 222 } });
    expect(r.status).toBe(200);
    expect(await precioEnBase("PENC3")).toBeNull();
  });

  it("agregar una cubierta desde el service con precio: queda sin precio (SCAL-75)", async () => {
    const r = await api("POST", "/taller/services", "encargado", {
      truck_id: ids.camion,
      fecha: FECHA,
      km: 9100,
      tipos: ["A"],
      cubiertas: [{ posicion: 3, actual: null, accion: "agregar", nueva: { modelo_id: modeloConPrecio, codigo: "PENC4", precio_usd: 333 } }],
    });
    expect(r.status).toBe(201);
    expect(await precioEnBase("PENC4")).toBeNull();
  });

  it("al ponerle precio después, el mecánico sí lo guarda, y el encargado sigue sin verlo", async () => {
    const c = await porCodigo("PENC1");
    expect((await api("PATCH", `/taller/cubiertas/${c.id}`, "mecanico", { version: c.version, precio_usd: 280 })).status).toBe(200);
    expect(await precioEnBase("PENC1")).toBe(280);
    expect((await porCodigo("PENC1", "mecanico")).precio_usd).toBe(280);
    expect(JSON.stringify(await porCodigo("PENC1", "encargado"))).not.toContain("precio");
  });

  it("el admin también escribe precios en una cubierta y en un modelo", async () => {
    const c = await porCodigo("PENC2");
    expect((await api("PATCH", `/taller/cubiertas/${c.id}`, "admin", { version: c.version, precio_usd: 290 })).status).toBe(200);
    expect(await precioEnBase("PENC2")).toBe(290);
    expect((await api("PATCH", `/taller/modelos/${modeloConPrecio}`, "admin", { precio_usd: 500 })).status).toBe(200);
    expect(await precioDelModelo(modeloConPrecio)).toBe(500);
  });
});
